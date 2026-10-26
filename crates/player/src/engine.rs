use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use crate::decode::StreamingDecoder;
use crate::output::{self, OutputInfo};
use crate::ring::SampleRing;
use crate::visualizer::{VisFrame, Visualizer, FFT_SIZE};
use crate::PlayerError;

/// Lock-free output ring, in interleaved samples. Stereo 48 kHz holds 4.0 s
/// (≈4.35 s at 44.1 k). After that the producer refills behind the callback.
/// A `free < 1024` check (samples, not frames) used to decode 1024 stereo
/// frames into a half-full slot and drop the tail — same pitch, ~2× timeline,
/// starting about 5 s into every track.
const RING_CAP: usize = 384_000;

pub struct Shared {
    pub playing: AtomicBool,
    pub ended: AtomicBool,
    pub decoder_eof: AtomicBool,
    pub volume: AtomicU32,
    pub speed: AtomicU32,
    pub position_frames: AtomicU64,
    pub position_residual: AtomicU32,
    pub duration_frames: AtomicU64,
    pub file_rate: AtomicU32,
    pub file_channels: AtomicU32,
    pub output_rate: AtomicU32,
    pub out_channels: AtomicU32,
    pub queue: SampleRing,
    pub pending_out: Mutex<Vec<f32>>,
    pub tap: Mutex<Vec<f32>>,
    pub vis: Mutex<Visualizer>,
    pub path: Mutex<Option<String>>,
    pub host: Mutex<String>,
    pub error: Mutex<Option<String>>,
    pub load_generation: AtomicU64,
}

#[derive(Debug, Clone)]
pub struct TrackInfo {
    pub path: String,
    pub sample_rate: u32,
    pub channels: u32,
    pub duration_secs: f64,
}

#[derive(Debug, Clone)]
pub struct Snapshot {
    pub path: Option<String>,
    pub playing: bool,
    pub ended: bool,
    pub position_secs: f64,
    pub duration_secs: f64,
    pub sample_rate: u32,
    pub channels: u32,
    pub output_sample_rate: u32,
    pub output_host: String,
    pub volume: f32,
    pub speed: f32,
    pub visualizer: VisFrame,
    pub error: Option<String>,
}

enum Cmd {
    Load {
        path: String,
        reply: Sender<Result<TrackInfo, PlayerError>>,
    },
    Play {
        reply: Sender<Result<(), PlayerError>>,
    },
    Pause {
        reply: Sender<()>,
    },
    Stop {
        reply: Sender<()>,
    },
    Seek {
        seconds: f64,
        reply: Sender<Result<(), PlayerError>>,
    },
    SetVolume(f32),
    SetSpeed(f32),
    Consume {
        frames: usize,
        reply: Sender<()>,
    },
    FillOutput {
        frames: usize,
        reply: Sender<()>,
    },
    ForceOutput {
        sample_rate: u32,
        channels: u32,
        reply: Sender<()>,
    },
    Shutdown,
}

pub struct Player {
    cmd: Sender<Cmd>,
    shared: Arc<Shared>,
    worker: Mutex<Option<JoinHandle<()>>>,
}

impl Player {
    pub fn start() -> Self {
        let shared = Arc::new(Shared {
            playing: AtomicBool::new(false),
            ended: AtomicBool::new(false),
            decoder_eof: AtomicBool::new(false),
            volume: AtomicU32::new(1.0f32.to_bits()),
            speed: AtomicU32::new(1.0f32.to_bits()),
            position_frames: AtomicU64::new(0),
            position_residual: AtomicU32::new(0.0f32.to_bits()),
            duration_frames: AtomicU64::new(0),
            file_rate: AtomicU32::new(0),
            file_channels: AtomicU32::new(0),
            output_rate: AtomicU32::new(0),
            out_channels: AtomicU32::new(0),
            queue: SampleRing::with_capacity(RING_CAP),
            pending_out: Mutex::new(Vec::new()),
            tap: Mutex::new(Vec::new()),
            vis: Mutex::new(Visualizer::new()),
            path: Mutex::new(None),
            host: Mutex::new("idle".into()),
            error: Mutex::new(None),
            load_generation: AtomicU64::new(0),
        });
        let (tx, rx) = mpsc::channel();
        let shared_worker = Arc::clone(&shared);
        let handle = thread::Builder::new()
            .name("muse-player".into())
            .spawn(move || worker_main(rx, shared_worker))
            .expect("spawn muse-player thread");
        Self {
            cmd: tx,
            shared,
            worker: Mutex::new(Some(handle)),
        }
    }

    pub fn load(&self, path: &str) -> Result<TrackInfo, PlayerError> {
        let (reply, rx) = mpsc::channel();
        self.cmd
            .send(Cmd::Load {
                path: path.to_string(),
                reply,
            })
            .map_err(|_| PlayerError::Unplayable("player thread stopped".into()))?;
        rx.recv_timeout(Duration::from_secs(30))
            .map_err(|_| PlayerError::Unplayable("timed out opening file".into()))?
    }

    pub fn play(&self) -> Result<(), PlayerError> {
        let (reply, rx) = mpsc::channel();
        self.cmd
            .send(Cmd::Play { reply })
            .map_err(|_| PlayerError::Unplayable("player thread stopped".into()))?;
        rx.recv_timeout(Duration::from_secs(5))
            .map_err(|_| PlayerError::Unplayable("timed out starting output".into()))?
    }

    pub fn pause(&self) {
        let (reply, rx) = mpsc::channel();
        if self.cmd.send(Cmd::Pause { reply }).is_ok() {
            let _ = rx.recv_timeout(Duration::from_secs(2));
        }
    }

    pub fn stop(&self) {
        let (reply, rx) = mpsc::channel();
        if self.cmd.send(Cmd::Stop { reply }).is_ok() {
            let _ = rx.recv_timeout(Duration::from_secs(2));
        }
    }

    pub fn seek(&self, seconds: f64) -> Result<(), PlayerError> {
        let (reply, rx) = mpsc::channel();
        self.cmd
            .send(Cmd::Seek { seconds, reply })
            .map_err(|_| PlayerError::Seek("player thread stopped".into()))?;
        rx.recv_timeout(Duration::from_secs(10))
            .map_err(|_| PlayerError::Seek("timed out seeking".into()))?
    }

    pub fn set_volume(&self, volume: f32) {
        let _ = self.cmd.send(Cmd::SetVolume(volume.clamp(0.0, 1.0)));
    }

    /// Linear resample. Pitch follows `speed`. There is no time-stretch.
    pub fn set_speed(&self, speed: f32) {
        let _ = self.cmd.send(Cmd::SetSpeed(speed.clamp(0.5, 2.0)));
    }

    /// Deterministic consume for tests. Decodes and advances as if output ran.
    pub fn consume(&self, frames: usize) {
        let (reply, rx) = mpsc::channel();
        if self.cmd.send(Cmd::Consume { frames, reply }).is_err() {
            return;
        }
        let _ = rx.recv_timeout(Duration::from_secs(10));
    }

    /// Drive the real output `fill` callback (not `consume_frames`).
    ///
    /// Primes the ring, runs `output::fill`, then clears `playing` unless the
    /// track ended so the silent-mode tick does not keep advancing.
    pub fn fill_output(&self, frames: usize) {
        let (reply, rx) = mpsc::channel();
        if self.cmd.send(Cmd::FillOutput { frames, reply }).is_err() {
            return;
        }
        let _ = rx.recv_timeout(Duration::from_secs(10));
    }

    /// Test helper: pretend the file advertised a different duration.
    pub fn override_duration_frames(&self, frames: u64) {
        self.shared.duration_frames.store(frames, Ordering::Relaxed);
    }

    /// Test helper: pin the sink format the way a real device would after `Play`.
    ///
    /// Rebuilds the ring at the new rate/channel count so queued file-rate
    /// samples are not played as if they were already device-rate.
    pub fn force_output_format(&self, sample_rate: u32, channels: u32) {
        let (reply, rx) = mpsc::channel();
        if self
            .cmd
            .send(Cmd::ForceOutput {
                sample_rate: sample_rate.max(1),
                channels: channels.max(1),
                reply,
            })
            .is_err()
        {
            return;
        }
        let _ = rx.recv_timeout(Duration::from_secs(2));
    }

    pub fn load_generation(&self) -> u64 {
        self.shared.load_generation.load(Ordering::Relaxed)
    }

    pub fn queued_samples(&self) -> usize {
        self.shared.queue.len() + self.shared.pending_out.lock().unwrap().len()
    }

    pub fn tap_samples(&self) -> Vec<f32> {
        self.shared.tap.lock().unwrap().clone()
    }

    pub fn snapshot(&self) -> Snapshot {
        self.snapshot_vis(false)
    }

    pub fn snapshot_vis(&self, visualizer: bool) -> Snapshot {
        let playing = self.shared.playing.load(Ordering::Relaxed);
        let output_rate = self.shared.output_rate.load(Ordering::Relaxed);
        let file_rate = self.shared.file_rate.load(Ordering::Relaxed);
        let rate = if output_rate > 0 {
            output_rate
        } else {
            file_rate
        };
        let channels = self.shared.out_channels.load(Ordering::Relaxed).max(1);
        let vis_frame = {
            let mut vis = self.shared.vis.lock().unwrap();
            if visualizer {
                let tap = self.shared.tap.lock().unwrap().clone();
                if playing || !tap.is_empty() {
                    vis.analyze(&tap, channels, rate);
                } else {
                    vis.decay(0.9);
                }
            }
            vis.frame()
        };
        let position_frames = self.shared.position_frames.load(Ordering::Relaxed);
        let duration_frames = self.shared.duration_frames.load(Ordering::Relaxed);
        let secs = |frames: u64| {
            if rate == 0 {
                0.0
            } else {
                frames as f64 / rate as f64
            }
        };
        Snapshot {
            path: self.shared.path.lock().unwrap().clone(),
            playing,
            ended: self.shared.ended.load(Ordering::Relaxed),
            position_secs: secs(position_frames),
            duration_secs: secs(duration_frames),
            sample_rate: file_rate,
            channels: self.shared.file_channels.load(Ordering::Relaxed),
            output_sample_rate: rate,
            output_host: self.shared.host.lock().unwrap().clone(),
            volume: f32::from_bits(self.shared.volume.load(Ordering::Relaxed)),
            speed: playback_speed(&self.shared),
            visualizer: vis_frame,
            error: self.shared.error.lock().unwrap().clone(),
        }
    }

    pub fn shutdown(&self) {
        let _ = self.cmd.send(Cmd::Shutdown);
        if let Some(handle) = self.worker.lock().unwrap().take() {
            let _ = handle.join();
        }
    }
}

impl Drop for Player {
    fn drop(&mut self) {
        self.shutdown();
    }
}

fn worker_main(cmd_rx: Receiver<Cmd>, shared: Arc<Shared>) {
    let mut decoder: Option<StreamingDecoder> = None;
    let mut stream: Option<cpal::Stream> = None;
    let mut silent = true;
    let mut last_tick = Instant::now();

    loop {
        let cmd = match cmd_rx.recv_timeout(Duration::from_millis(4)) {
            Ok(cmd) => Some(cmd),
            Err(RecvTimeoutError::Timeout) => None,
            Err(RecvTimeoutError::Disconnected) => break,
        };

        if let Some(cmd) = cmd {
            match cmd {
                Cmd::Shutdown => {
                    drop(stream);
                    break;
                }
                Cmd::Load { path, reply } => {
                    shared.playing.store(false, Ordering::Relaxed);
                    shared.ended.store(false, Ordering::Relaxed);
                    shared.decoder_eof.store(false, Ordering::Relaxed);
                    shared.load_generation.fetch_add(1, Ordering::Relaxed);
                    drop(stream.take());
                    silent = true;
                    reset_transport(&shared);
                    shared.tap.lock().unwrap().clear();
                    shared.vis.lock().unwrap().reset();
                    let result = StreamingDecoder::open(&path).map(|opened| {
                        shared
                            .file_rate
                            .store(opened.sample_rate, Ordering::Relaxed);
                        shared
                            .file_channels
                            .store(opened.channels, Ordering::Relaxed);
                        shared
                            .output_rate
                            .store(opened.sample_rate, Ordering::Relaxed);
                        shared
                            .out_channels
                            .store(opened.channels, Ordering::Relaxed);
                        shared
                            .duration_frames
                            .store(opened.duration_frames, Ordering::Relaxed);
                        *shared.path.lock().unwrap() = Some(opened.path.clone());
                        *shared.host.lock().unwrap() = "idle".into();
                        *shared.error.lock().unwrap() = None;
                        let info = TrackInfo {
                            path: opened.path.clone(),
                            sample_rate: opened.sample_rate,
                            channels: opened.channels,
                            duration_secs: opened.duration_secs(),
                        };
                        decoder = Some(opened);
                        info
                    });
                    if result.is_err() {
                        decoder = None;
                        *shared.path.lock().unwrap() = None;
                    }
                    let _ = reply.send(result);
                }
                Cmd::Play { reply } => {
                    if decoder.is_none() {
                        let _ = reply.send(Err(PlayerError::Unplayable("nothing loaded".into())));
                        continue;
                    }
                    if should_restart_from_start(&shared, decoder.as_ref()) {
                        restart_from_start(&shared, decoder.as_mut());
                    }
                    drop(stream.take());
                    let result = match try_start_output(&shared) {
                        Ok((started, info)) => {
                            apply_output_info(&shared, &info, decoder.as_mut());
                            stream = Some(started);
                            silent = false;
                            *shared.host.lock().unwrap() = info.host;
                            *shared.error.lock().unwrap() = None;
                            Ok(())
                        }
                        Err(err) => {
                            silent = true;
                            shared
                                .output_rate
                                .store(shared.file_rate.load(Ordering::Relaxed), Ordering::Relaxed);
                            shared.out_channels.store(
                                shared.file_channels.load(Ordering::Relaxed),
                                Ordering::Relaxed,
                            );
                            *shared.host.lock().unwrap() = "silent".into();
                            *shared.error.lock().unwrap() = Some(err);
                            Ok(())
                        }
                    };
                    if result.is_ok() {
                        shared.ended.store(false, Ordering::Relaxed);
                        shared.playing.store(true, Ordering::Relaxed);
                        last_tick = Instant::now();
                    }
                    let _ = reply.send(result);
                }
                Cmd::Pause { reply } => {
                    shared.playing.store(false, Ordering::Relaxed);
                    let _ = reply.send(());
                }
                Cmd::Stop { reply } => {
                    shared.playing.store(false, Ordering::Relaxed);
                    restart_from_start(&shared, decoder.as_mut());
                    let _ = reply.send(());
                }
                Cmd::Seek { seconds, reply } => {
                    let result = (|| {
                        let dec = decoder
                            .as_mut()
                            .ok_or_else(|| PlayerError::Seek("nothing loaded".into()))?;
                        let duration = dec.duration_secs();
                        let seconds = if duration > 0.0 {
                            seconds.clamp(0.0, duration)
                        } else {
                            seconds.max(0.0)
                        };
                        dec.seek(seconds)?;
                        after_decoder_seek(&shared, seconds);
                        Ok(())
                    })();
                    let _ = reply.send(result);
                }
                Cmd::SetVolume(volume) => {
                    shared
                        .volume
                        .store(volume.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
                }
                Cmd::SetSpeed(speed) => {
                    let speed = speed.clamp(0.5, 2.0);
                    let prev = playback_speed(&shared);
                    shared.speed.store(speed.to_bits(), Ordering::Relaxed);
                    // Re-applying 1× (settings restore, player-bar effect) must
                    // not seek or drain. That would skip queued audio.
                    if (speed - prev).abs() >= f32::EPSILON {
                        if let Some(dec) = decoder.as_mut() {
                            let rate = shared.output_rate.load(Ordering::Relaxed).max(1);
                            let seconds =
                                shared.position_frames.load(Ordering::Relaxed) as f64 / rate as f64;
                            if dec.seek(seconds).is_ok() {
                                drain_queue(&shared);
                                shared.tap.lock().unwrap().clear();
                                shared.decoder_eof.store(false, Ordering::Relaxed);
                            }
                        }
                    }
                }
                Cmd::Consume { frames, reply } => {
                    if let Some(dec) = decoder.as_mut() {
                        fill_queue(&shared, dec, frames);
                    }
                    consume_frames(&shared, frames);
                    let _ = reply.send(());
                }
                Cmd::FillOutput { frames, reply } => {
                    let out_ch = shared.out_channels.load(Ordering::Relaxed).max(1) as usize;
                    if let Some(dec) = decoder.as_mut() {
                        fill_queue(&shared, dec, RING_CAP / out_ch.max(1));
                    }
                    shared.playing.store(true, Ordering::Relaxed);
                    let mut data = vec![0.0f32; frames.max(1) * out_ch];
                    output::fill(&mut data, &shared);
                    if shared.playing.load(Ordering::Relaxed)
                        && !shared.ended.load(Ordering::Relaxed)
                    {
                        shared.playing.store(false, Ordering::Relaxed);
                    }
                    let _ = reply.send(());
                }
                Cmd::ForceOutput {
                    sample_rate,
                    channels,
                    reply,
                } => {
                    apply_output_info(
                        &shared,
                        &OutputInfo {
                            host: shared.host.lock().unwrap().clone(),
                            sample_rate,
                            channels,
                        },
                        decoder.as_mut(),
                    );
                    let _ = reply.send(());
                }
            }
        }

        if let Some(dec) = decoder.as_mut() {
            fill_queue(&shared, dec, 2048);
        }

        if silent && shared.playing.load(Ordering::Relaxed) {
            let rate = shared.output_rate.load(Ordering::Relaxed).max(1) as f64;
            let dt = last_tick.elapsed().as_secs_f64();
            last_tick = Instant::now();
            let frames = ((dt * rate) as usize).clamp(1, 8192);
            consume_frames(&shared, frames);
        } else if !shared.playing.load(Ordering::Relaxed) {
            last_tick = Instant::now();
        }
    }
}

fn try_start_output(shared: &Arc<Shared>) -> Result<(cpal::Stream, OutputInfo), String> {
    if std::env::var("MUSE_PLAYER_SILENT").ok().as_deref() == Some("1") {
        return Err("MUSE_PLAYER_SILENT=1".into());
    }
    output::start_stream(Arc::clone(shared))
}

fn apply_output_info(shared: &Shared, info: &OutputInfo, decoder: Option<&mut StreamingDecoder>) {
    let old_rate = shared.output_rate.load(Ordering::Relaxed);
    let old_ch = shared.out_channels.load(Ordering::Relaxed);
    let seconds = if old_rate > 0 {
        shared.position_frames.load(Ordering::Relaxed) as f64 / old_rate as f64
    } else {
        0.0
    };
    shared
        .output_rate
        .store(info.sample_rate, Ordering::Relaxed);
    shared.out_channels.store(info.channels, Ordering::Relaxed);
    if let Some(dec) = decoder.as_ref() {
        let duration = if dec.sample_rate == 0 || info.sample_rate == 0 {
            0
        } else {
            (dec.duration_frames as u128 * info.sample_rate as u128 / dec.sample_rate as u128)
                as u64
        };
        shared.duration_frames.store(duration, Ordering::Relaxed);
    }
    let changed = old_rate != info.sample_rate || old_ch != info.channels;
    if changed {
        if let Some(dec) = decoder {
            let _ = dec.seek(seconds);
        }
        after_decoder_seek(shared, seconds);
    }
}

fn reset_transport(shared: &Shared) {
    drain_queue(shared);
    shared.position_frames.store(0, Ordering::Relaxed);
    shared
        .position_residual
        .store(0.0f32.to_bits(), Ordering::Relaxed);
}

fn after_decoder_seek(shared: &Shared, seconds: f64) {
    drain_queue(shared);
    shared.tap.lock().unwrap().clear();
    shared.ended.store(false, Ordering::Relaxed);
    shared.decoder_eof.store(false, Ordering::Relaxed);
    shared
        .position_residual
        .store(0.0f32.to_bits(), Ordering::Relaxed);
    let out_rate = shared.output_rate.load(Ordering::Relaxed);
    shared
        .position_frames
        .store((seconds * out_rate as f64) as u64, Ordering::Relaxed);
}

fn restart_from_start(shared: &Shared, decoder: Option<&mut StreamingDecoder>) {
    if let Some(dec) = decoder {
        let _ = dec.seek(0.0);
    }
    after_decoder_seek(shared, 0.0);
}

fn should_restart_from_start(shared: &Shared, decoder: Option<&StreamingDecoder>) -> bool {
    if shared.ended.load(Ordering::Relaxed) {
        return true;
    }
    let duration = shared.duration_frames.load(Ordering::Relaxed);
    let position = shared.position_frames.load(Ordering::Relaxed);
    if duration > 0 && position >= duration {
        return true;
    }
    decoder.is_some_and(|dec| dec.eof) && shared.queue.is_empty()
}

pub fn drain_queue(shared: &Shared) {
    shared.pending_out.lock().unwrap().clear();
    shared.queue.clear();
}

pub fn pop_samples(shared: &Shared, buf: &mut [f32]) -> usize {
    shared.queue.pop(buf)
}

pub fn try_pop_samples(shared: &Shared, buf: &mut [f32]) -> usize {
    shared.queue.pop(buf)
}

fn fill_queue(shared: &Shared, decoder: &mut StreamingDecoder, min_frames: usize) {
    if decoder.eof {
        shared.decoder_eof.store(true, Ordering::Relaxed);
        flush_pending(shared);
        return;
    }
    let out_rate = shared.output_rate.load(Ordering::Relaxed).max(1);
    let out_ch = shared.out_channels.load(Ordering::Relaxed).max(1) as usize;
    let min_samples = min_frames * out_ch;
    let mut pushed = flush_pending(shared);
    loop {
        if pushed >= min_samples || decoder.eof {
            break;
        }
        let file_rate = decoder.sample_rate.max(1);
        let from = source_rate(file_rate, playback_speed(shared));
        // 1024 file frames, worst-case output samples after speed + rate + channel map.
        let chunk_out_frames =
            ((1024u64 * out_rate as u64 + u64::from(from) - 1) / u64::from(from)).max(1) as usize;
        let chunk_out_samples = chunk_out_frames * out_ch;
        if shared.queue.free() < chunk_out_samples {
            break;
        }
        let Ok(frames) = decoder.read_frames(1024) else {
            decoder.eof = true;
            break;
        };
        if frames.is_empty() {
            decoder.eof = true;
            break;
        }
        let file_ch = decoder.channels.max(1) as usize;
        let from = source_rate(decoder.sample_rate.max(1), playback_speed(shared));
        let resampled = resample_interleaved(&frames, file_ch, from, out_rate);
        let mapped = map_channels(&resampled, file_ch, out_ch);
        pushed += push_mapped(shared, &mapped);
    }
    if decoder.eof {
        shared.decoder_eof.store(true, Ordering::Relaxed);
    }
}

fn flush_pending(shared: &Shared) -> usize {
    let mut pending = shared.pending_out.lock().unwrap();
    if pending.is_empty() {
        return 0;
    }
    let n = shared.queue.push(&pending);
    pending.drain(..n);
    n
}

fn push_mapped(shared: &Shared, mapped: &[f32]) -> usize {
    let n = shared.queue.push(mapped);
    if n < mapped.len() {
        shared
            .pending_out
            .lock()
            .unwrap()
            .extend_from_slice(&mapped[n..]);
    }
    n
}

fn consume_frames(shared: &Shared, frames: usize) {
    let ch = shared.out_channels.load(Ordering::Relaxed).max(1) as usize;
    let n = frames.max(1) * ch;
    let mut buf = vec![0.0f32; n];
    let popped = pop_samples(shared, &mut buf);
    apply_output_samples(shared, &buf[..popped], popped < n);
}

pub fn apply_output_samples(shared: &Shared, samples: &[f32], underrun: bool) {
    if !samples.is_empty() {
        if let Ok(mut tap) = shared.tap.try_lock() {
            tap.extend_from_slice(samples);
            let cap = FFT_SIZE * 8;
            if tap.len() > cap {
                let drain = tap.len() - FFT_SIZE * 4;
                tap.drain(..drain);
            }
        }
        let ch = shared.out_channels.load(Ordering::Relaxed).max(1) as usize;
        let frames_got = samples.len() / ch;
        advance_position(shared, frames_got as u64);
        let duration = shared.duration_frames.load(Ordering::Relaxed);
        let position = shared.position_frames.load(Ordering::Relaxed);
        if duration > 0 && position >= duration {
            mark_ended(shared, false);
            return;
        }
    }
    if underrun && shared.decoder_eof.load(Ordering::Relaxed) && shared.queue.is_empty() {
        mark_ended(shared, true);
    }
}

fn advance_position(shared: &Shared, output_frames: u64) {
    let speed = playback_speed(shared) as f64;
    let residual = f32::from_bits(shared.position_residual.load(Ordering::Relaxed)) as f64;
    let raw = output_frames as f64 * speed + residual;
    let advanced = raw.floor() as u64;
    let new_residual = (raw - advanced as f64) as f32;
    shared
        .position_residual
        .store(new_residual.to_bits(), Ordering::Relaxed);
    shared
        .position_frames
        .fetch_add(advanced, Ordering::Relaxed);
}

fn mark_ended(shared: &Shared, eof: bool) {
    shared.playing.store(false, Ordering::Relaxed);
    shared.ended.store(true, Ordering::Relaxed);
    if eof {
        let duration = shared.duration_frames.load(Ordering::Relaxed);
        let position = shared.position_frames.load(Ordering::Relaxed);
        if duration == 0 || position < duration {
            shared.duration_frames.store(position, Ordering::Relaxed);
        }
    }
}

fn playback_speed(shared: &Shared) -> f32 {
    f32::from_bits(shared.speed.load(Ordering::Relaxed)).clamp(0.5, 2.0)
}

fn source_rate(file_rate: u32, speed: f32) -> u32 {
    ((file_rate as f64) * speed as f64).round().max(1.0) as u32
}

pub fn map_channels(input: &[f32], in_ch: usize, out_ch: usize) -> Vec<f32> {
    let in_ch = in_ch.max(1);
    let out_ch = out_ch.max(1);
    if in_ch == out_ch {
        return input.to_vec();
    }
    let frames = input.len() / in_ch;
    let mut out = vec![0.0f32; frames * out_ch];
    for i in 0..frames {
        if in_ch == 1 && out_ch >= 2 {
            let sample = input[i];
            out[i * out_ch] = sample;
            out[i * out_ch + 1] = sample;
        } else if in_ch >= 2 && out_ch == 1 {
            out[i] = (input[i * in_ch] + input[i * in_ch + 1]) * 0.5;
        } else {
            for c in 0..out_ch {
                out[i * out_ch + c] = if c < in_ch { input[i * in_ch + c] } else { 0.0 };
            }
        }
    }
    out
}

pub fn resample_interleaved(samples: &[f32], channels: usize, from: u32, to: u32) -> Vec<f32> {
    let channels = channels.max(1);
    if from == 0 || to == 0 || from == to || samples.len() < channels {
        return samples.to_vec();
    }
    let in_frames = samples.len() / channels;
    let out_frames = ((in_frames as f64 * to as f64 / from as f64).round() as usize).max(1);
    let mut out = vec![0.0f32; out_frames * channels];
    for of in 0..out_frames {
        let src = of as f64 * from as f64 / to as f64;
        let i = (src.floor() as usize).min(in_frames.saturating_sub(1));
        let i2 = (i + 1).min(in_frames.saturating_sub(1));
        let t = (src - i as f64) as f32;
        for c in 0..channels {
            let a = samples[i * channels + c];
            let b = samples[i2 * channels + c];
            out[of * channels + c] = a + (b - a) * t;
        }
    }
    out
}
