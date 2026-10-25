use std::sync::Arc;

use napi::bindgen_prelude::*;
use napi_derive::napi;

use muse_player::{PeakExtractor, PeakView, Player, Snapshot, TrackInfo, VisFrame};

#[napi(object)]
pub struct JsTrackInfo {
    pub path: String,
    pub sample_rate: u32,
    pub channels: u32,
    pub duration_secs: f64,
}

#[napi(object)]
pub struct JsVisFrame {
    pub spectrum: Vec<f64>,
    pub peaks: Vec<f64>,
    pub waveform: Vec<f64>,
    pub peak_l: f64,
    pub peak_r: f64,
}

#[napi(object)]
pub struct JsPlayerSnapshot {
    pub path: Option<String>,
    pub playing: bool,
    pub ended: bool,
    pub position_secs: f64,
    pub duration_secs: f64,
    pub sample_rate: u32,
    pub channels: u32,
    pub output_sample_rate: u32,
    pub output_host: String,
    pub volume: f64,
    pub speed: f64,
    pub visualizer: JsVisFrame,
    pub error: Option<String>,
    pub file_peaks: Option<Vec<f64>>,
    pub file_peaks_path: Option<String>,
    pub file_peaks_error: Option<String>,
}

pub struct LoadTask {
    player: Arc<Player>,
    path: String,
}

#[napi]
impl Task for LoadTask {
    type Output = TrackInfo;
    type JsValue = JsTrackInfo;

    fn compute(&mut self) -> Result<Self::Output> {
        self.player
            .load(&self.path)
            .map_err(|err| Error::from_reason(err.to_string()))
    }

    fn resolve(&mut self, _: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(to_js_info(output))
    }
}

#[napi]
pub struct NativePlayer {
    inner: Arc<Player>,
    peaks: PeakExtractor,
}

#[napi]
impl NativePlayer {
    #[napi(constructor)]
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Player::start()),
            peaks: PeakExtractor::new(),
        }
    }

    /// Blocking load. Prefer `loadAsync` from the UI thread.
    #[napi]
    pub fn load(&self, path: String) -> Result<JsTrackInfo> {
        self.inner
            .load(&path)
            .map(to_js_info)
            .map_err(|err| Error::from_reason(err.to_string()))
    }

    /// Opens the file on the libuv pool so the JS thread is not blocked.
    #[napi]
    pub fn load_async(&self, path: String) -> AsyncTask<LoadTask> {
        AsyncTask::new(LoadTask {
            player: Arc::clone(&self.inner),
            path,
        })
    }

    #[napi]
    pub fn play(&self) -> Result<()> {
        self.inner
            .play()
            .map_err(|err| Error::from_reason(err.to_string()))
    }

    #[napi]
    pub fn pause(&self) {
        self.inner.pause();
    }

    #[napi]
    pub fn stop(&self) {
        self.inner.stop();
    }

    #[napi]
    pub fn seek(&self, seconds: f64) -> Result<()> {
        self.inner
            .seek(seconds)
            .map_err(|err| Error::from_reason(err.to_string()))
    }

    #[napi]
    pub fn set_volume(&self, volume: f64) {
        self.inner.set_volume(volume as f32);
    }

    #[napi]
    pub fn set_speed(&self, speed: f64) {
        self.inner.set_speed(speed as f32);
    }

    #[napi]
    pub fn consume(&self, frames: u32) {
        self.inner.consume(frames as usize);
    }

    /// Transport snapshot. Pass `true` only when the spectrum is on screen.
    #[napi]
    pub fn snapshot(&self, visualizer: Option<bool>) -> JsPlayerSnapshot {
        to_js_snapshot(
            self.inner.snapshot_vis(visualizer.unwrap_or(false)),
            self.peaks.peek(),
        )
    }

    #[napi]
    pub fn request_file_peaks(&self, path: String) {
        self.peaks.request(path);
    }

    #[napi]
    pub fn cancel_file_peaks(&self) {
        self.peaks.cancel();
    }

    #[napi]
    pub fn shutdown(&self) {
        self.peaks.cancel();
        self.inner.shutdown();
    }
}

fn to_js_info(info: TrackInfo) -> JsTrackInfo {
    JsTrackInfo {
        path: info.path,
        sample_rate: info.sample_rate,
        channels: info.channels,
        duration_secs: info.duration_secs,
    }
}

fn to_js_vis(frame: VisFrame) -> JsVisFrame {
    JsVisFrame {
        spectrum: frame.spectrum.into_iter().map(f64::from).collect(),
        peaks: frame.peaks.into_iter().map(f64::from).collect(),
        waveform: frame.waveform.into_iter().map(f64::from).collect(),
        peak_l: frame.peak_l as f64,
        peak_r: frame.peak_r as f64,
    }
}

fn to_js_snapshot(snap: Snapshot, peaks: PeakView) -> JsPlayerSnapshot {
    let file_peaks = peaks
        .buckets
        .map(|buckets| buckets.into_iter().map(f64::from).collect());
    JsPlayerSnapshot {
        path: snap.path,
        playing: snap.playing,
        ended: snap.ended,
        position_secs: snap.position_secs,
        duration_secs: snap.duration_secs,
        sample_rate: snap.sample_rate,
        channels: snap.channels,
        output_sample_rate: snap.output_sample_rate,
        output_host: snap.output_host,
        volume: snap.volume as f64,
        speed: snap.speed as f64,
        visualizer: to_js_vis(snap.visualizer),
        error: snap.error,
        file_peaks,
        file_peaks_path: peaks.path,
        file_peaks_error: peaks.error,
    }
}
