//! Lossless WAV → AIFF: the same PCM samples, big-endian, in an AIFF container.

use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use crate::IdentityError;

const PCM: u16 = 1;
const EXTENSIBLE: u16 = 0xfffe;
const UNKNOWN_SIZE: u64 = u32::MAX as u64;
/// COMM and SSND headers, plus the `AIFF` form type.
const AIFF_OVERHEAD: u64 = 4 + 26 + 16;

struct WavPcm {
    channels: u16,
    sample_rate: u32,
    bits: u16,
    data_start: u64,
    data_len: u64,
}

/// Refuses anything it can't carry over bit for bit (float, compressed, 8-bit, more
/// than two channels, truncated files) and never overwrites `dest`. Tags and cover are
/// not copied; write them to `dest` afterwards.
pub fn convert_wav_to_aiff(source: &str, dest: &str) -> Result<(), IdentityError> {
    let dest = Path::new(dest);
    if dest.try_exists()? {
        return Err(convert("destination already exists"));
    }
    let mut reader = BufReader::new(File::open(source)?);
    let wav = read_header(&mut reader)?;
    reader.seek(SeekFrom::Start(wav.data_start))?;

    let partial = partial_path(dest);
    let file = OpenOptions::new().write(true).create_new(true).open(&partial)?;
    let written = write_aiff(&mut reader, &wav, file).and_then(|()| {
        if dest.try_exists()? {
            return Err(convert("destination already exists"));
        }
        Ok(fs::rename(&partial, dest)?)
    });
    if written.is_err() {
        let _ = fs::remove_file(&partial);
    }
    written
}

fn partial_path(dest: &Path) -> PathBuf {
    let mut name = dest.as_os_str().to_owned();
    name.push(".muse-partial");
    PathBuf::from(name)
}

fn read_header(reader: &mut (impl Read + Seek)) -> Result<WavPcm, IdentityError> {
    let file_len = reader.seek(SeekFrom::End(0))?;
    reader.rewind()?;
    let mut riff = [0u8; 12];
    read_or(reader, &mut riff, "not a WAV file")?;
    if &riff[0..4] != b"RIFF" || &riff[8..12] != b"WAVE" {
        return Err(convert("not a WAV file"));
    }

    let mut format: Option<(u16, u32, u16)> = None;
    loop {
        let mut head = [0u8; 8];
        read_or(reader, &mut head, "WAV has no audio data")?;
        let size = u32::from_le_bytes([head[4], head[5], head[6], head[7]]) as u64;
        let start = reader.stream_position()?;
        match &head[0..4] {
            b"fmt " => format = Some(read_format(reader, size)?),
            b"data" => {
                let (channels, sample_rate, bits) = format.ok_or_else(|| convert("WAV has no format chunk"))?;
                let available = file_len.saturating_sub(start);
                let declared = if size == UNKNOWN_SIZE { available } else { size };
                if declared > available {
                    return Err(convert("WAV is truncated"));
                }
                let frame = channels as u64 * (bits / 8) as u64;
                let data_len = declared - declared % frame;
                if data_len == 0 {
                    return Err(convert("WAV has no audio data"));
                }
                if AIFF_OVERHEAD + data_len + data_len % 2 > UNKNOWN_SIZE {
                    return Err(convert("WAV is too large for AIFF"));
                }
                return Ok(WavPcm { channels, sample_rate, bits, data_start: start, data_len });
            }
            _ => {}
        }
        reader.seek(SeekFrom::Start(start + size + size % 2))?;
    }
}

fn read_format(reader: &mut impl Read, size: u64) -> Result<(u16, u32, u16), IdentityError> {
    let mut body = [0u8; 40];
    let len = size.min(40) as usize;
    if len < 16 {
        return Err(convert("WAV format chunk is too short"));
    }
    read_or(reader, &mut body[..len], "WAV format chunk is too short")?;
    let u16_at = |at: usize| u16::from_le_bytes([body[at], body[at + 1]]);
    let mut tag = u16_at(0);
    if tag == EXTENSIBLE {
        if len < 40 {
            return Err(convert("WAV format chunk is too short"));
        }
        tag = u16_at(24);
    }
    let (channels, bits) = (u16_at(2), u16_at(14));
    let sample_rate = u32::from_le_bytes([body[4], body[5], body[6], body[7]]);
    if tag != PCM {
        return Err(convert("only integer PCM WAV converts to AIFF without loss"));
    }
    // 8-bit is left out: symphonia counts the AIFF pad byte as a sample, which would change identity.
    if !matches!(bits, 16 | 24 | 32) {
        return Err(convert("unsupported WAV bit depth"));
    }
    if !matches!(channels, 1 | 2) {
        return Err(convert("only mono and stereo WAV can be converted"));
    }
    if sample_rate == 0 || u16_at(12) != channels * (bits / 8) {
        return Err(convert("WAV format chunk is inconsistent"));
    }
    Ok((channels, sample_rate, bits))
}

fn write_aiff(reader: &mut impl Read, wav: &WavPcm, file: File) -> Result<(), IdentityError> {
    let width = (wav.bits / 8) as usize;
    let pad = wav.data_len % 2;
    let frames = wav.data_len / (wav.channels as u64 * width as u64);

    let mut out = BufWriter::new(file);
    out.write_all(b"FORM")?;
    out.write_all(&((AIFF_OVERHEAD + wav.data_len + pad) as u32).to_be_bytes())?;
    out.write_all(b"AIFFCOMM")?;
    out.write_all(&18u32.to_be_bytes())?;
    out.write_all(&wav.channels.to_be_bytes())?;
    out.write_all(&(frames as u32).to_be_bytes())?;
    out.write_all(&wav.bits.to_be_bytes())?;
    out.write_all(&extended_rate(wav.sample_rate))?;
    out.write_all(b"SSND")?;
    out.write_all(&((8 + wav.data_len) as u32).to_be_bytes())?;
    out.write_all(&[0u8; 8])?;

    // Divisible by every sample width, so no sample straddles two reads.
    let mut buf = vec![0u8; 12 * 8192];
    let mut left = wav.data_len;
    while left > 0 {
        let take = left.min(buf.len() as u64) as usize;
        let block = &mut buf[..take];
        read_or(reader, block, "WAV is truncated")?;
        block.chunks_exact_mut(width).for_each(|sample| sample.reverse());
        out.write_all(block)?;
        left -= take as u64;
    }
    if pad == 1 {
        out.write_all(&[0])?;
    }
    let file = out.into_inner().map_err(|err| IdentityError::Io(err.into_error()))?;
    file.sync_all()?;
    Ok(())
}

/// AIFF stores the sample rate as an 80-bit extended float.
fn extended_rate(rate: u32) -> [u8; 10] {
    let shift = rate.leading_zeros();
    let exponent = 16383 + 31 - shift as u16;
    let mantissa = (rate as u64) << (32 + shift);
    let mut out = [0u8; 10];
    out[..2].copy_from_slice(&exponent.to_be_bytes());
    out[2..].copy_from_slice(&mantissa.to_be_bytes());
    out
}

fn read_or(reader: &mut impl Read, buf: &mut [u8], reason: &str) -> Result<(), IdentityError> {
    reader.read_exact(buf).map_err(|err| match err.kind() {
        io::ErrorKind::UnexpectedEof => convert(reason),
        _ => IdentityError::Io(err),
    })
}

fn convert(reason: &str) -> IdentityError {
    IdentityError::Convert(reason.to_string())
}
