use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::Seek;
use std::path::Path;
use symphonia::core::audio::{AudioBufferRef, SampleBuffer, SignalSpec};
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

use crate::fingerprint::FingerprinterSink;
use crate::{aiff, format_from_path, IdentityError};

#[derive(Debug, Clone)]
pub struct AudioInfo {
    pub pcm_sha256: String,
    pub format: String,
    pub codec: String,
    pub sample_rate: u32,
    pub channels: u32,
    pub bits_per_sample: u32,
    pub duration_secs: f64,
    pub frame_count: u64,
    pub samples: Vec<i16>,
}

pub fn decode_pcm(path: &str) -> Result<AudioInfo, IdentityError> {
    let mut file = File::open(path)?;
    let frame_limit = aiff::stated_frames(&mut file)?.unwrap_or(u64::MAX);
    file.rewind()?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = Path::new(path).extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions {
                enable_gapless: true,
                ..Default::default()
            },
            &MetadataOptions::default(),
        )
        .map_err(|err| IdentityError::Unplayable(err.to_string()))?;

    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or_else(|| IdentityError::Unplayable("no audio track".into()))?
        .clone();

    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions { verify: false })
        .map_err(|err| IdentityError::Unplayable(err.to_string()))?;

    let track_id = track.id;
    let mut sample_buf: Option<SampleBuffer<i16>> = None;
    let mut spec: Option<SignalSpec> = None;
    let mut hasher = Sha256::new();
    let mut samples: Vec<i16> = Vec::new();
    let mut frame_count = 0u64;

    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(SymphoniaError::IoError(err))
                if err.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(SymphoniaError::ResetRequired) => {
                decoder.reset();
                continue;
            }
            Err(SymphoniaError::DecodeError(_)) => continue,
            Err(_) => break,
        };

        if packet.track_id() != track_id {
            continue;
        }

        let decoded = match decoder.decode(&packet) {
            Ok(decoded) => decoded,
            Err(SymphoniaError::DecodeError(_)) => continue,
            Err(err) => return Err(IdentityError::Unplayable(err.to_string())),
        };

        if sample_buf.is_none() {
            spec = Some(*decoded.spec());
            let duration = decoded.capacity() as u64;
            sample_buf = Some(SampleBuffer::<i16>::new(duration, *decoded.spec()));
        }

        if let Some(buf) = sample_buf.as_mut() {
            copy_decoded(buf, &decoded);
            let channels = spec.map(|s| s.channels.count()).unwrap_or(1).max(1);
            let room = (frame_limit - frame_count).saturating_mul(channels as u64);
            let all = buf.samples();
            let chunk = &all[..all.len().min(usize::try_from(room).unwrap_or(usize::MAX))];
            for sample in chunk {
                hasher.update(sample.to_le_bytes());
            }
            samples.extend_from_slice(chunk);
            frame_count += chunk.len() as u64 / channels as u64;
        }
    }

    let spec = spec.ok_or_else(|| IdentityError::Unplayable("decoder produced no pcm".into()))?;
    let channels = spec.channels.count() as u32;
    let sample_rate = spec.rate;
    let duration_secs = if sample_rate == 0 {
        0.0
    } else {
        frame_count as f64 / sample_rate as f64
    };

    Ok(AudioInfo {
        pcm_sha256: hex_sha(hasher),
        format: format_from_path(path),
        codec: codec_name(track.codec_params.codec),
        sample_rate,
        channels,
        bits_per_sample: track.codec_params.bits_per_sample.unwrap_or(16),
        duration_secs,
        frame_count,
        samples,
    })
}

fn copy_decoded(buf: &mut SampleBuffer<i16>, decoded: &AudioBufferRef<'_>) {
    buf.copy_interleaved_ref(decoded.clone());
}

fn hex_sha(hasher: Sha256) -> String {
    let digest = hasher.finalize();
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(64);
    for byte in digest {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

fn codec_name(codec: symphonia::core::codecs::CodecType) -> String {
    format!("{codec:?}")
        .trim_start_matches("CodecType(")
        .trim_end_matches(')')
        .to_ascii_lowercase()
}

impl FingerprinterSink for AudioInfo {
    fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    fn channels(&self) -> u32 {
        self.channels
    }

    fn samples(&self) -> &[i16] {
        &self.samples
    }
}
