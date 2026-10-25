use std::cell::RefCell;
use std::sync::atomic::Ordering;
use std::sync::Arc;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample, Stream};

use crate::engine::{advance_played, finish_output_block, try_pop_samples, Shared};
use crate::visualizer::FFT_SIZE;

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
    let file_rate = shared.file_rate.load(Ordering::Relaxed);
    let default = device
        .default_output_config()
        .map_err(|err| err.to_string())?;

    let mut chosen = default.clone();
    if let Ok(configs) = device.supported_output_configs() {
        let ranges: Vec<_> = configs.collect();
        let pick = |want_f32: bool| {
            ranges.iter().find_map(|range| {
                if want_f32 && range.sample_format() != SampleFormat::F32 {
                    return None;
                }
                if file_rate > 0
                    && range.min_sample_rate().0 <= file_rate
                    && range.max_sample_rate().0 >= file_rate
                {
                    range.try_with_sample_rate(cpal::SampleRate(file_rate))
                } else {
                    Some(range.with_max_sample_rate())
                }
            })
        };
        if let Some(config) = pick(true).or_else(|| pick(false)) {
            chosen = config;
        }
    }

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
        let Some((popped, drained)) = try_pop_samples(shared, scratch) else {
            for slot in data.iter_mut() {
                *slot = T::from_sample_(0.0);
            }
            return;
        };
        if popped < scratch.len() {
            scratch[popped..].fill(0.0);
        }

        if popped > 0 {
            if shared.analyze.load(Ordering::Relaxed) {
                if let Ok(mut tap) = shared.tap.try_lock() {
                    tap.extend_from_slice(&scratch[..popped]);
                    let cap = FFT_SIZE * 8;
                    if tap.len() > cap {
                        let drain = tap.len() - FFT_SIZE * 4;
                        tap.drain(..drain);
                    }
                }
            }
            let ch = shared.out_channels.load(Ordering::Relaxed).max(1) as usize;
            advance_played(shared, (popped / ch) as u64);
        }

        finish_output_block(shared, drained);

        let volume = f32::from_bits(shared.volume.load(Ordering::Relaxed)).clamp(0.0, 1.0);
        for (slot, sample) in data.iter_mut().zip(scratch.iter()) {
            *slot = T::from_sample_(*sample * volume);
        }
    });
}
