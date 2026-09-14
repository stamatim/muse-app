use napi::bindgen_prelude::*;
use napi_derive::napi;

use muse_player::{Player, Snapshot, TrackInfo, VisFrame};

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
    pub position_secs: f64,
    pub duration_secs: f64,
    pub sample_rate: u32,
    pub channels: u32,
    pub output_sample_rate: u32,
    pub output_host: String,
    pub volume: f64,
    pub visualizer: JsVisFrame,
    pub error: Option<String>,
}

#[napi]
pub struct NativePlayer {
    inner: Player,
}

#[napi]
impl NativePlayer {
    #[napi(constructor)]
    pub fn new() -> Self {
        Self {
            inner: Player::start(),
        }
    }

    #[napi]
    pub fn load(&self, path: String) -> Result<JsTrackInfo> {
        self.inner
            .load(&path)
            .map(to_js_info)
            .map_err(|err| Error::from_reason(err.to_string()))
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
    pub fn consume(&self, frames: u32) {
        self.inner.consume(frames as usize);
    }

    #[napi]
    pub fn snapshot(&self) -> JsPlayerSnapshot {
        to_js_snapshot(self.inner.snapshot())
    }

    #[napi]
    pub fn shutdown(&self) {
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

fn to_js_snapshot(snap: Snapshot) -> JsPlayerSnapshot {
    JsPlayerSnapshot {
        path: snap.path,
        playing: snap.playing,
        position_secs: snap.position_secs,
        duration_secs: snap.duration_secs,
        sample_rate: snap.sample_rate,
        channels: snap.channels,
        output_sample_rate: snap.output_sample_rate,
        output_host: snap.output_host,
        volume: snap.volume as f64,
        visualizer: to_js_vis(snap.visualizer),
        error: snap.error,
    }
}
