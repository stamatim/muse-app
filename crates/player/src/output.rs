use std::cell::RefCell;
use std::sync::atomic::Ordering;
use std::sync::Arc;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample, Stream, SupportedStreamConfig};

use crate::engine::{apply_output_samples, try_pop_samples, Shared};

thread_local! {
    static SCRATCH: RefCell<Vec<f32>> = const { RefCell::new(Vec::new()) };
}

pub struct OutputInfo {
    pub host: String,
    pub sample_rate: u32,
    pub channels: u32,
}

pub fn start_stream(shared: Arc<Shared>) -> Result<(Stream, OutputInfo), String> {
    let host = cpal::default_host();
    let host_name = format!("{:?}", host.id()).to_lowercase();
    let device = host
        .default_output_device()
        .ok_or_else(|| "no output device".to_string())?;
    let default = device
        .default_output_config()
        .map_err(|err| err.to_string())?;

    // Pin the device default. On CoreAudio (cpal 0.15) a non-default rate or
    // channel count often starts at the current hardware format and then the
    // HAL switches. A 1↔2 channel flip sounds like ~2×; 48k↔96k is exactly 2×.
    // Resample in the engine instead of asking the device to change.
    let chosen = prefer_f32_matching_default(&device, default);

    let sample_rate = chosen.sample_rate().0;
    let channels = chosen.channels() as u32;
    let format = chosen.sample_format();
    let config = chosen.config();
    let info = OutputInfo {
        host: host_name,
        sample_rate,
        channels,
    };

    let stream = match format {
        SampleFormat::F32 => build::<f32>(&device, &config, Arc::clone(&shared))?,
        SampleFormat::I16 => build::<i16>(&device, &config, Arc::clone(&shared))?,
        SampleFormat::I32 => build::<i32>(&device, &config, Arc::clone(&shared))?,
        SampleFormat::U16 => build::<u16>(&device, &config, Arc::clone(&shared))?,
        other => return Err(format!("unsupported sample format {other:?}")),
    };
    stream.play().map_err(|err| err.to_string())?;
    Ok((stream, info))
}

/// Keep the default rate and channel count. Only upgrade the sample format to
/// f32 when the device offers that pair. Never pick the first supported range
/// (often mono, or `with_max_sample_rate()` = 96 kHz).
pub fn prefer_f32_matching_default(
    device: &cpal::Device,
    default: SupportedStreamConfig,
) -> SupportedStreamConfig {
    if default.sample_format() == SampleFormat::F32 {
        return default;
    }
    let want_rate = default.sample_rate();
    let want_ch = default.channels();
    if let Ok(configs) = device.supported_output_configs() {
        for range in configs {
            if range.sample_format() != SampleFormat::F32 || range.channels() != want_ch {
                continue;
            }
            if range.min_sample_rate() > want_rate || range.max_sample_rate() < want_rate {
                continue;
            }
            if let Some(cfg) = range.try_with_sample_rate(want_rate) {
                return cfg;
            }
        }
    }
    default
}

/// Rate/channel pick used by tests. Always follows the device default so a
/// later HAL switch cannot reinterpret queued frames.
pub fn pick_device_format(default_rate: u32, default_channels: u32, _file_rate: u32) -> (u32, u32) {
    (default_rate.max(1), default_channels.max(1))
}

fn build<T>(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    shared: Arc<Shared>,
) -> Result<Stream, String>
where
    T: SizedSample + FromSample<f32>,
{
    device
        .build_output_stream(
            config,
            move |data: &mut [T], _| fill(data, &shared),
            |err| eprintln!("muse player output: {err}"),
            None,
        )
        .map_err(|err| err.to_string())
}

pub(crate) fn fill<T: FromSample<f32>>(data: &mut [T], shared: &Shared) {
    if !shared.playing.load(Ordering::Relaxed) {
        for slot in data.iter_mut() {
            *slot = T::from_sample_(0.0);
        }
        return;
    }

    SCRATCH.with(|cell| {
        let mut scratch = cell.borrow_mut();
        if scratch.len() < data.len() {
            scratch.resize(data.len(), 0.0);
        }
        let scratch = &mut scratch[..data.len()];
        let popped = try_pop_samples(shared, scratch);
        if popped < scratch.len() {
            scratch[popped..].fill(0.0);
        }
        apply_output_samples(shared, &scratch[..popped], popped < data.len());
        let volume = f32::from_bits(shared.volume.load(Ordering::Relaxed)).clamp(0.0, 1.0);
        for (slot, sample) in data.iter_mut().zip(scratch.iter()) {
            *slot = T::from_sample_(*sample * volume);
        }
    });
}
