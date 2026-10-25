use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use crate::decode::StreamingDecoder;
use crate::output::{self, OutputInfo};
use crate::visualizer::{VisFrame, Visualizer, FFT_SIZE};
use crate::PlayerError;

const RING_CAP: usize = 384_000;
const FRAC_SCALE: f64 = 1_000_000.0;

pub struct Shared {
    pub playing: AtomicBool,
    pub volume: AtomicU32,
    pub speed: AtomicU32,
    pub position_frames: AtomicU64,
    pub position_frac: AtomicU32,
    pub duration_frames: AtomicU64,
    pub file_rate: AtomicU32,
    pub file_channels: AtomicU32,
    pub output_rate: AtomicU32,
    pub out_channels: AtomicU32,
    pub queue: Mutex<VecDeque<f32>>,
    pub tap: Mutex<Vec<f32>>,
    pub vis: Mutex<Visualizer>,
    pub path: Mutex<Option<String>>,
    pub host: Mutex<String>,
    pub error: Mutex<Option<String>>,
    pub loading: AtomicBool,
    pub pending_play: AtomicBool,
    pub ended: AtomicBool,
    pub eof: AtomicBool,
    pub analyze: AtomicBool,
    pub load_gen: AtomicU64,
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
    pub loading: bool,
    pub ended: bool,
}

enum Cmd {
    Load {
        path: String,
        gen: u64,
        reply: Option<Sender<Result<TrackInfo, PlayerError>>>,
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
    SetSpeed {
        speed: f32,
        reply: Sender<()>,
    },
    Consume {
        frames: usize,
        reply: Sender<()>,
    },
    FillOutput {
        frames: usize,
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
            volume: AtomicU32::new(1.0f32.to_bits()),
            speed: AtomicU32::new(1.0f32.to_bits()),
            position_frames: AtomicU64::new(0),
            position_frac: AtomicU32::new(0),
            duration_frames: AtomicU64::new(0),
            file_rate: AtomicU32::new(0),
            file_channels: AtomicU32::new(0),
            output_rate: AtomicU32::new(0),
            out_channels: AtomicU32::new(0),
            queue: Mutex::new(VecDeque::with_capacity(RING_CAP)),
            tap: Mutex::new(Vec::new()),
            vis: Mutex::new(Visualizer::new()),
            path: Mutex::new(None),
            host: Mutex::new("idle".into()),
            error: Mutex::new(None),
            loading: AtomicBool::new(false),
            pending_play: AtomicBool::new(false),
            ended: AtomicBool::new(false),
            eof: AtomicBool::new(false),
            analyze: AtomicBool::new(true),
            load_gen: AtomicU64::new(0),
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
        let gen = self.begin_load(path);
        let (reply, rx) = mpsc::channel();
        self.cmd
            .send(Cmd::Load {
                path: path.to_string(),
                gen,
                reply: Some(reply),
            })
            .map_err(|_| PlayerError::Unplayable("player thread stopped".into()))?;
        rx.recv_timeout(Duration::from_secs(30))
            .map_err(|_| PlayerError::Unplayable("timed out opening file".into()))?
    }

    fn begin_load(&self, path: &str) -> u64 {
        let gen = self.shared.load_gen.fetch_add(1, Ordering::Relaxed) + 1;
        self.shared.loading.store(true, Ordering::Relaxed);
        self.shared.ended.store(false, Ordering::Relaxed);
        self.shared.playing.store(false, Ordering::Relaxed);
        *self.shared.path.lock().unwrap() = Some(path.to_string());
        *self.shared.error.lock().unwrap() = None;
        // `load()` sends its own command after this; fire-and-forget callers send here.
        gen
    }

    pub fn request_load(&self, path: &str) {
        let gen = self.begin_load(path);
        let _ = self.cmd.send(Cmd::Load {
            path: path.to_string(),
            gen,
            reply: None,
        });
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
        let (reply, rx) = mpsc::channel();
        if self
            .cmd
            .send(Cmd::SetSpeed {
                speed: speed.clamp(0.5, 2.0),
                reply,
            })
            .is_ok()
        {
            let _ = rx.recv_timeout(Duration::from_secs(2));
        }
    }

    /// Deterministic consume for tests. Decodes and advances as if output ran.
    pub fn consume(&self, frames: usize) {
        let (reply, rx) = mpsc::channel();
        if self.cmd.send(Cmd::Consume { frames, reply }).is_err() {
            return;
        }
        let _ = rx.recv_timeout(Duration::from_secs(10));
    }

    /// Drive the real `output::fill` callback path. Used by tests; not the silent `consume()`.
    pub fn fill_output(&self, frames: usize) {
        let (reply, rx) = mpsc::channel();
        if self.cmd.send(Cmd::FillOutput { frames, reply }).is_err() {
            return;
        }
        let _ = rx.recv_timeout(Duration::from_secs(10));
    }

    pub fn set_visualizer_enabled(&self, enabled: bool) {
        self.shared.analyze.store(enabled, Ordering::Relaxed);
    }

    pub fn override_duration_secs(&self, secs: f64) {
        let rate = output_rate(&self.shared);
        let frames = if rate == 0 || secs <= 0.0 {
            0
        } else {
            (secs * rate as f64).round() as u64
        };
        self.shared.duration_frames.store(frames, Ordering::Relaxed);
    }

    pub fn snapshot(&self) -> Snapshot {
        let playing = self.shared.playing.load(Ordering::Relaxed);
        let output_rate = self.shared.output_rate.load(Ordering::Relaxed);
        let file_rate = self.shared.file_rate.load(Ordering::Relaxed);
        let rate = if output_rate > 0 {
            output_rate
        } else {
            file_rate
        };
        let channels = self.shared.out_channels.load(Ordering::Relaxed).max(1);
        let analyze = self.shared.analyze.load(Ordering::Relaxed);
        let visualizer = if analyze {
            let tap = self.shared.tap.lock().unwrap().clone();
            let mut vis = self.shared.vis.lock().unwrap();
            if playing || !tap.is_empty() {
                vis.analyze(&tap, channels, rate);
            } else {
                vis.decay(0.9);
            }
            vis.frame()
        } else {
            VisFrame::default()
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
            position_secs: secs(position_frames),
            duration_secs: secs(duration_frames),
            sample_rate: file_rate,
            channels: self.shared.file_channels.load(Ordering::Relaxed),
            output_sample_rate: rate,
            output_host: self.shared.host.lock().unwrap().clone(),
            volume: f32::from_bits(self.shared.volume.load(Ordering::Relaxed)),
            speed: playback_speed(&self.shared),
            visualizer,
            error: self.shared.error.lock().unwrap().clone(),
            loading: self.shared.loading.load(Ordering::Relaxed),
            ended: self.shared.ended.load(Ordering::Relaxed),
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
                Cmd::Load { path, gen, reply } => {
                    shared.playing.store(false, Ordering::Relaxed);
                    drop(stream.take());
                    silent = true;
                    drain_queue(&shared);
                    shared.tap.lock().unwrap().clear();
                    shared.vis.lock().unwrap().reset();
                    shared.position_frames.store(0, Ordering::Relaxed);
                    shared.position_frac.store(0, Ordering::Relaxed);
                    shared.eof.store(false, Ordering::Relaxed);
                    shared.ended.store(false, Ordering::Relaxed);
                    let result = StreamingDecoder::open(&path).map(|opened| {
                        let info = TrackInfo {
                            path: opened.path.clone(),
                            sample_rate: opened.sample_rate,
                            channels: opened.channels,
                            duration_secs: opened.duration_secs(),
                        };
                        (opened, info)
                    });
                    if gen != shared.load_gen.load(Ordering::Relaxed) {
                        if let Some(reply) = reply {
                            let _ = reply.send(result.map(|(_, info)| info));
                        }
                        continue;
                    }
                    match result {
                        Ok((opened, info)) => {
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
                            decoder = Some(opened);
                            shared.loading.store(false, Ordering::Relaxed);
                            if let Some(reply) = reply {
                                let _ = reply.send(Ok(info));
                            }
                            if shared.pending_play.load(Ordering::Relaxed) {
                                shared.pending_play.store(false, Ordering::Relaxed);
                                restart_if_ended(&mut decoder, &shared);
                                start_playback(
                                    &shared,
                                    decoder.as_ref(),
                                    &mut stream,
                                    &mut silent,
                                    &mut last_tick,
                                );
                            }
                        }
                        Err(err) => {
                            decoder = None;
                            *shared.path.lock().unwrap() = None;
                            *shared.error.lock().unwrap() = Some(err.to_string());
                            shared.pending_play.store(false, Ordering::Relaxed);
                            shared.playing.store(false, Ordering::Relaxed);
                            shared.loading.store(false, Ordering::Relaxed);
                            if let Some(reply) = reply {
                                let _ = reply.send(Err(err));
                            }
                        }
                    }
                }
                Cmd::Play { reply } => {
                    if shared.loading.load(Ordering::Relaxed) {
                        shared.pending_play.store(true, Ordering::Relaxed);
                        shared.playing.store(true, Ordering::Relaxed);
                        shared.ended.store(false, Ordering::Relaxed);
                        let _ = reply.send(Ok(()));
                        continue;
                    }
                    if decoder.is_none() {
                        let _ = reply.send(Err(PlayerError::Unplayable("nothing loaded".into())));
                        continue;
                    }
                    restart_if_ended(&mut decoder, &shared);
                    start_playback(
                        &shared,
                        decoder.as_ref(),
                        &mut stream,
                        &mut silent,
                        &mut last_tick,
                    );
                    let _ = reply.send(Ok(()));
                }
                Cmd::Pause { reply } => {
                    shared.playing.store(false, Ordering::Relaxed);
                    shared.pending_play.store(false, Ordering::Relaxed);
                    let _ = reply.send(());
                }
                Cmd::Stop { reply } => {
                    shared.playing.store(false, Ordering::Relaxed);
                    shared.pending_play.store(false, Ordering::Relaxed);
                    shared.ended.store(false, Ordering::Relaxed);
                    if let Some(dec) = decoder.as_mut() {
                        let _ = dec.seek(0.0);
                    }
                    drain_queue(&shared);
                    reset_playhead(&shared);
                    shared.eof.store(false, Ordering::Relaxed);
                    shared.tap.lock().unwrap().clear();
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
                        drain_queue(&shared);
                        shared.tap.lock().unwrap().clear();
                        let out_rate = shared.output_rate.load(Ordering::Relaxed);
                        shared
                            .position_frames
                            .store((seconds * out_rate as f64) as u64, Ordering::Relaxed);
                        shared.position_frac.store(0, Ordering::Relaxed);
                        shared.eof.store(false, Ordering::Relaxed);
                        shared.ended.store(false, Ordering::Relaxed);
                        Ok(())
                    })();
                    let _ = reply.send(result);
                }
                Cmd::SetVolume(volume) => {
                    shared
                        .volume
                        .store(volume.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
                }
                Cmd::SetSpeed { speed, reply } => {
                    shared
                        .speed
                        .store(speed.clamp(0.5, 2.0).to_bits(), Ordering::Relaxed);
                    drain_queue(&shared);
                    if let Some(dec) = decoder.as_mut() {
                        seek_decoder_to_playhead(&shared, dec);
                    }
                    let _ = reply.send(());
                }
                Cmd::Consume { frames, reply } => {
                    if let Some(dec) = decoder.as_mut() {
                        fill_queue(&shared, dec, frames);
                    }
                    consume_frames(&shared, frames);
                    let _ = reply.send(());
                }
                Cmd::FillOutput { frames, reply } => {
                    if let Some(dec) = decoder.as_mut() {
                        fill_queue(&shared, dec, frames);
                    }
                    render_output(&shared, frames);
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

fn start_playback(
    shared: &Arc<Shared>,
    decoder: Option<&StreamingDecoder>,
    stream: &mut Option<cpal::Stream>,
    silent: &mut bool,
    last_tick: &mut Instant,
) {
    drop(stream.take());
    match try_start_output(shared) {
        Ok((started, info)) => {
            apply_output_info(shared, &info, decoder);
            *stream = Some(started);
            *silent = false;
            *shared.host.lock().unwrap() = info.host;
            *shared.error.lock().unwrap() = None;
        }
        Err(err) => {
            *silent = true;
            shared
                .output_rate
                .store(shared.file_rate.load(Ordering::Relaxed), Ordering::Relaxed);
            shared.out_channels.store(
                shared.file_channels.load(Ordering::Relaxed),
                Ordering::Relaxed,
            );
            *shared.host.lock().unwrap() = "silent".into();
            *shared.error.lock().unwrap() = Some(err);
        }
    }
    shared.playing.store(true, Ordering::Relaxed);
    shared.ended.store(false, Ordering::Relaxed);
    *last_tick = Instant::now();
}

fn restart_if_ended(decoder: &mut Option<StreamingDecoder>, shared: &Shared) {
    let Some(dec) = decoder.as_mut() else {
        return;
    };
    if !at_end(shared, dec.eof) {
        return;
    }
    let _ = dec.seek(0.0);
    drain_queue(shared);
    reset_playhead(shared);
    shared.eof.store(false, Ordering::Relaxed);
    shared.ended.store(false, Ordering::Relaxed);
    shared.tap.lock().unwrap().clear();
}

fn at_end(shared: &Shared, decoder_eof: bool) -> bool {
    if shared.ended.load(Ordering::Relaxed) {
        return true;
    }
    if decoder_eof && queue_is_empty(shared) {
        return true;
    }
    let duration = shared.duration_frames.load(Ordering::Relaxed);
    let position = shared.position_frames.load(Ordering::Relaxed);
    duration > 0 && position >= duration
}

fn seek_decoder_to_playhead(shared: &Shared, dec: &mut StreamingDecoder) {
    let rate = output_rate(shared).max(1);
    let seconds = shared.position_frames.load(Ordering::Relaxed) as f64 / rate as f64;
    if dec.seek(seconds).is_ok() {
        shared.eof.store(false, Ordering::Relaxed);
    }
}

fn reset_playhead(shared: &Shared) {
    shared.position_frames.store(0, Ordering::Relaxed);
    shared.position_frac.store(0, Ordering::Relaxed);
}

fn output_rate(shared: &Shared) -> u32 {
    let output_rate = shared.output_rate.load(Ordering::Relaxed);
    if output_rate > 0 {
        output_rate
    } else {
        shared.file_rate.load(Ordering::Relaxed)
    }
}

fn try_start_output(shared: &Arc<Shared>) -> Result<(cpal::Stream, OutputInfo), String> {
    if std::env::var("MUSE_PLAYER_SILENT").ok().as_deref() == Some("1") {
        return Err("MUSE_PLAYER_SILENT=1".into());
    }
    output::start_stream(Arc::clone(shared))
}

fn apply_output_info(shared: &Shared, info: &OutputInfo, decoder: Option<&StreamingDecoder>) {
    shared
        .output_rate
        .store(info.sample_rate, Ordering::Relaxed);
    shared.out_channels.store(info.channels, Ordering::Relaxed);
    if let Some(dec) = decoder {
        let duration = if dec.sample_rate == 0 || info.sample_rate == 0 {
            0
        } else {
            (dec.duration_frames as u128 * info.sample_rate as u128 / dec.sample_rate as u128)
                as u64
        };
        shared.duration_frames.store(duration, Ordering::Relaxed);
    }
}

pub fn drain_queue(shared: &Shared) {
    shared.queue.lock().unwrap().clear();
}

fn queue_is_empty(shared: &Shared) -> bool {
    shared.queue.lock().unwrap().is_empty()
}

fn pop_from_queue(queue: &mut VecDeque<f32>, buf: &mut [f32]) -> (usize, bool) {
    let n = buf.len().min(queue.len());
    if n == 0 {
        return (0, queue.is_empty());
    }
    for (slot, sample) in buf.iter_mut().take(n).zip(queue.drain(..n)) {
        *slot = sample;
    }
    (n, queue.is_empty())
}

pub fn pop_samples(shared: &Shared, buf: &mut [f32]) -> (usize, bool) {
    let mut queue = shared.queue.lock().unwrap();
    pop_from_queue(&mut queue, buf)
}

pub fn try_pop_samples(shared: &Shared, buf: &mut [f32]) -> Option<(usize, bool)> {
    let mut queue = shared.queue.try_lock().ok()?;
    Some(pop_from_queue(&mut queue, buf))
}

fn fill_queue(shared: &Shared, decoder: &mut StreamingDecoder, min_frames: usize) {
    if decoder.eof {
        shared.eof.store(true, Ordering::Relaxed);
        return;
    }
    let out_rate = shared.output_rate.load(Ordering::Relaxed).max(1);
    let out_ch = shared.out_channels.load(Ordering::Relaxed).max(1) as usize;
    let file_rate = decoder.sample_rate.max(1);
    let file_ch = decoder.channels.max(1) as usize;
    let min_samples = min_frames * out_ch;
    let mut pushed = 0usize;
    loop {
        let len = shared.queue.lock().unwrap().len();
        if len > RING_CAP.saturating_sub(1024) || pushed >= min_samples || decoder.eof {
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
        let from = source_rate(file_rate, playback_speed(shared));
        let resampled = resample_interleaved(&frames, file_ch, from, out_rate);
        let mapped = map_channels(&resampled, file_ch, out_ch);
        shared.queue.lock().unwrap().extend(mapped.iter().copied());
        pushed += mapped.len();
    }
    shared.eof.store(decoder.eof, Ordering::Relaxed);
}

fn consume_frames(shared: &Shared, frames: usize) {
    let ch = shared.out_channels.load(Ordering::Relaxed).max(1) as usize;
    let n = frames.max(1) * ch;
    let mut buf = vec![0.0f32; n];
    let (popped, drained) = pop_samples(shared, &mut buf);
    if popped > 0 {
        buf.truncate(popped);
        advance_played(shared, (popped / ch) as u64);
        push_tap(shared, &buf);
    }
    finish_output_block(shared, drained);
}

fn render_output(shared: &Shared, frames: usize) {
    let ch = shared.out_channels.load(Ordering::Relaxed).max(1) as usize;
    let n = frames.max(1) * ch;
    let mut data = vec![0.0f32; n];
    let was_playing = shared.playing.load(Ordering::Relaxed);
    shared.playing.store(true, Ordering::Relaxed);
    output::fill(&mut data, shared);
    if !shared.ended.load(Ordering::Relaxed) {
        shared.playing.store(was_playing, Ordering::Relaxed);
    }
}

fn push_tap(shared: &Shared, samples: &[f32]) {
    if !shared.analyze.load(Ordering::Relaxed) {
        return;
    }
    let Ok(mut tap) = shared.tap.try_lock() else {
        return;
    };
    tap.extend_from_slice(samples);
    let ch = shared.out_channels.load(Ordering::Relaxed).max(1) as usize;
    let cap = FFT_SIZE * ch * 2;
    if tap.len() > cap {
        let drain = tap.len() - FFT_SIZE * ch;
        tap.drain(..drain);
    }
}

pub(crate) fn advance_played(shared: &Shared, output_frames: u64) {
    if output_frames == 0 {
        return;
    }
    let speed = playback_speed(shared) as f64;
    let carry = f64::from(shared.position_frac.load(Ordering::Relaxed)) / FRAC_SCALE;
    let total = output_frames as f64 * speed + carry;
    let whole = total.floor();
    let frac = ((total - whole) * FRAC_SCALE).round() as u32;
    shared.position_frac.store(frac, Ordering::Relaxed);
    shared
        .position_frames
        .fetch_add(whole as u64, Ordering::Relaxed);
}

pub(crate) fn finish_output_block(shared: &Shared, drained: bool) {
    let duration = shared.duration_frames.load(Ordering::Relaxed);
    let position = shared.position_frames.load(Ordering::Relaxed);
    if duration > 0 && position >= duration {
        mark_ended(shared);
        return;
    }
    if drained && shared.eof.load(Ordering::Relaxed) {
        mark_ended(shared);
    }
}

fn mark_ended(shared: &Shared) {
    shared.playing.store(false, Ordering::Relaxed);
    shared.ended.store(true, Ordering::Relaxed);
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
    let out_frames = (in_frames as u64 * to as u64 / from as u64).max(1) as usize;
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
