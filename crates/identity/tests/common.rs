#![allow(dead_code)]

use std::path::Path;

/// Deterministic full-range noise, so a wrong byte order or sign never matches by luck.
pub fn noise(len: usize) -> Vec<u8> {
    let mut state = 0x2545_f491_u32;
    (0..len)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            (state >> 24) as u8
        })
        .collect()
}

pub fn tone_i16(freq: f64, seconds: f64, rate: u32) -> Vec<u8> {
    (0..(rate as f64 * seconds) as usize)
        .flat_map(|i| {
            let sample = (2.0 * std::f64::consts::PI * freq * i as f64 / rate as f64).sin();
            ((sample * 0.4 * 32767.0).round() as i16).to_le_bytes()
        })
        .collect()
}

pub struct Fmt {
    pub tag: u16,
    pub channels: u16,
    pub rate: u32,
    pub bits: u16,
}

pub fn pcm(channels: u16, rate: u32, bits: u16) -> Fmt {
    Fmt { tag: 1, channels, rate, bits }
}

pub fn chunk(id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut out = id.to_vec();
    out.extend((body.len() as u32).to_le_bytes());
    out.extend(body);
    if body.len() % 2 == 1 {
        out.push(0);
    }
    out
}

pub fn fmt_chunk(fmt: &Fmt) -> Vec<u8> {
    let align = fmt.channels * (fmt.bits / 8);
    let mut body = Vec::new();
    body.extend(fmt.tag.to_le_bytes());
    body.extend(fmt.channels.to_le_bytes());
    body.extend(fmt.rate.to_le_bytes());
    body.extend((fmt.rate * align as u32).to_le_bytes());
    body.extend(align.to_le_bytes());
    body.extend(fmt.bits.to_le_bytes());
    chunk(b"fmt ", &body)
}

pub fn extensible_chunk(fmt: &Fmt) -> Vec<u8> {
    let mut body = fmt_chunk(&Fmt { tag: 0xfffe, ..*fmt })[8..].to_vec();
    body.extend(22u16.to_le_bytes());
    body.extend(fmt.bits.to_le_bytes());
    body.extend((if fmt.channels == 1 { 4u32 } else { 3u32 }).to_le_bytes());
    body.extend(fmt.tag.to_le_bytes());
    body.extend([0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71]);
    chunk(b"fmt ", &body)
}

pub fn riff(chunks: &[Vec<u8>]) -> Vec<u8> {
    let body: Vec<u8> = chunks.concat();
    let mut out = b"RIFF".to_vec();
    out.extend((4 + body.len() as u32).to_le_bytes());
    out.extend(b"WAVE");
    out.extend(body);
    out
}

pub fn write_wav(path: &Path, fmt: &Fmt, data: &[u8]) {
    std::fs::write(path, riff(&[fmt_chunk(fmt), chunk(b"data", data)])).unwrap();
}

pub fn mp3(path: &Path) {
    std::fs::copy(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/tone.mp3"), path).unwrap();
}
