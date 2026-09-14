use std::fs::File;
use std::path::Path;

use symphonia::core::audio::{AudioBufferRef, SampleBuffer};
use symphonia::core::codecs::{Decoder, DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::core::units::Time;

use crate::PlayerError;

pub struct StreamingDecoder {
    pub path: String,
    pub sample_rate: u32,
    pub channels: u32,
    pub duration_frames: u64,
    pub eof: bool,
    format: Box<dyn FormatReader>,
    decoder: Box<dyn Decoder>,
    track_id: u32,
    leftover: Vec<f32>,
}

impl StreamingDecoder {
    pub fn open(path: &str) -> Result<Self, PlayerError> {
        let file = File::open(path).map_err(|err| PlayerError::Unplayable(err.to_string()))?;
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
            .map_err(|err| PlayerError::Unplayable(err.to_string()))?;

        let format = probed.format;
        let track = format
            .tracks()
            .iter()
            .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
            .ok_or_else(|| PlayerError::Unplayable("no audio track".into()))?
            .clone();

        let decoder = symphonia::default::get_codecs()
            .make(&track.codec_params, &DecoderOptions { verify: false })
            .map_err(|err| PlayerError::Unplayable(err.to_string()))?;

        let sample_rate = track.codec_params.sample_rate.unwrap_or(0);
        let channels = track
            .codec_params
            .channels
            .map(|ch| ch.count() as u32)
            .unwrap_or(0);
        let duration_frames = track.codec_params.n_frames.unwrap_or(0);

        let mut opened = Self {
            path: path.to_string(),
            sample_rate,
            channels,
            duration_frames,
            eof: false,
            format,
            decoder,
            track_id: track.id,
            leftover: Vec::new(),
        };

        if opened.sample_rate == 0 || opened.channels == 0 {
            let peek = opened.read_frames(128)?;
            opened.leftover = peek;
            opened.eof = false;
            opened.seek(0.0)?;
        }

        if opened.sample_rate == 0 {
            return Err(PlayerError::Unplayable("unknown sample rate".into()));
        }
        if opened.channels == 0 {
            opened.channels = 1;
        }
        Ok(opened)
    }

    pub fn duration_secs(&self) -> f64 {
        if self.sample_rate == 0 {
            0.0
        } else {
            self.duration_frames as f64 / self.sample_rate as f64
        }
    }

    pub fn seek(&mut self, seconds: f64) -> Result<(), PlayerError> {
        let seconds = seconds.max(0.0);
        let whole = seconds.floor() as u64;
        let frac = seconds - whole as f64;
        self.format
            .seek(
                SeekMode::Accurate,
                SeekTo::Time {
                    time: Time { seconds: whole, frac },
                    track_id: Some(self.track_id),
                },
            )
            .map_err(|err| PlayerError::Seek(err.to_string()))?;
        self.decoder.reset();
        self.leftover.clear();
        self.eof = false;
        Ok(())
    }

    pub fn read_frames(&mut self, max_frames: usize) -> Result<Vec<f32>, PlayerError> {
        let channels = self.channels.max(1) as usize;
        let want = max_frames.max(1) * channels;
        let mut out = std::mem::take(&mut self.leftover);

        while out.len() < want && !self.eof {
            match self.next_packet_samples()? {
                Some(samples) => out.extend_from_slice(&samples),
                None => {
                    self.eof = true;
                    break;
                }
            }
        }

        if out.len() > want {
            self.leftover = out.split_off(want);
        }
        Ok(out)
    }

    fn next_packet_samples(&mut self) -> Result<Option<Vec<f32>>, PlayerError> {
        loop {
            let packet = match self.format.next_packet() {
                Ok(packet) => packet,
                Err(SymphoniaError::IoError(err))
                    if err.kind() == std::io::ErrorKind::UnexpectedEof =>
                {
                    return Ok(None);
                }
                Err(SymphoniaError::ResetRequired) => {
                    self.decoder.reset();
                    continue;
                }
                Err(SymphoniaError::DecodeError(_)) => continue,
                Err(_) => return Ok(None),
            };

            if packet.track_id() != self.track_id {
                continue;
            }

            let decoded = match self.decoder.decode(&packet) {
                Ok(decoded) => decoded,
                Err(SymphoniaError::DecodeError(_)) => continue,
                Err(err) => return Err(PlayerError::Unplayable(err.to_string())),
            };

            let spec = *decoded.spec();
            self.sample_rate = spec.rate;
            self.channels = spec.channels.count() as u32;

            let mut buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
            copy_decoded(&mut buf, &decoded);
            return Ok(Some(buf.samples().to_vec()));
        }
    }
}

fn copy_decoded(buf: &mut SampleBuffer<f32>, decoded: &AudioBufferRef<'_>) {
    buf.copy_interleaved_ref(decoded.clone());
}
