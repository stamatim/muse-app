mod common;

use common::*;
use muse_identity::{convert_wav_to_aiff, probe};
use std::path::Path;
use symphonia::core::{audio::SampleBuffer, io::MediaSourceStream, probe::Hint};
use tempfile::tempdir;

/// Every decoded sample at full depth, plus rate and channel count.
fn decode(path: &Path) -> (u32, usize, Vec<i32>) {
    let mss = MediaSourceStream::new(Box::new(std::fs::File::open(path).unwrap()), Default::default());
    let mut hint = Hint::new();
    hint.with_extension(path.extension().unwrap().to_str().unwrap());
    let mut format = symphonia::default::get_probe()
        .format(&hint, mss, &Default::default(), &Default::default())
        .unwrap()
        .format;
    let params = format.tracks()[0].codec_params.clone();
    let mut decoder = symphonia::default::get_codecs().make(&params, &Default::default()).unwrap();
    let mut samples = Vec::new();
    let mut spec = None;
    while let Ok(packet) = format.next_packet() {
        let decoded = decoder.decode(&packet).unwrap();
        spec = Some(*decoded.spec());
        let mut buf = SampleBuffer::<i32>::new(decoded.capacity() as u64, *decoded.spec());
        buf.copy_interleaved_ref(decoded);
        samples.extend_from_slice(buf.samples());
    }
    let spec = spec.unwrap();
    (spec.rate, spec.channels.count(), samples)
}

fn s(path: &Path) -> &str {
    path.to_str().unwrap()
}

#[test]
fn every_pcm_depth_decodes_to_identical_samples() {
    for bits in [16u16, 24, 32] {
        for channels in [1u16, 2] {
            for rate in [44_100u32, 48_000, 96_000] {
                let dir = tempdir().unwrap();
                let (wav, aiff) = (dir.path().join("in.wav"), dir.path().join("out.aiff"));
                let frames = 5_001;
                let data = noise(frames * channels as usize * bits as usize / 8);
                write_wav(&wav, &pcm(channels, rate, bits), &data);
                convert_wav_to_aiff(s(&wav), s(&aiff)).unwrap();
                let (left, right) = (decode(&wav), decode(&aiff));
                assert_eq!(left.2.len(), frames * channels as usize, "{bits}-bit {channels}ch fixture");
                assert!(left == right, "{bits}-bit {channels}ch {rate} Hz differs");
            }
        }
    }
}

#[test]
fn long_audio_is_complete_across_buffer_boundaries() {
    let dir = tempdir().unwrap();
    let (wav, aiff) = (dir.path().join("in.wav"), dir.path().join("out.aiff"));
    for bits in [16u16, 24, 32] {
        let _ = std::fs::remove_file(&aiff);
        write_wav(&wav, &pcm(2, 44_100, bits), &noise(bits as usize / 4 * 100_003));
        convert_wav_to_aiff(s(&wav), s(&aiff)).unwrap();
        assert!(decode(&wav) == decode(&aiff), "{bits}-bit");
    }
}

#[test]
fn extensible_wav_and_odd_sized_chunks_convert() {
    let dir = tempdir().unwrap();
    let (wav, aiff) = (dir.path().join("in.wav"), dir.path().join("out.aiff"));
    let fmt = pcm(2, 48_000, 24);
    let bytes = riff(&[chunk(b"junk", b"odd"), extensible_chunk(&fmt), chunk(b"data", &noise(6 * 1_000)), chunk(b"LIST", b"INFO")]);
    std::fs::write(&wav, bytes).unwrap();
    convert_wav_to_aiff(s(&wav), s(&aiff)).unwrap();
    assert!(decode(&wav) == decode(&aiff));
}

#[test]
fn streamed_wav_with_unknown_data_size_reads_to_the_end() {
    let dir = tempdir().unwrap();
    let (wav, aiff) = (dir.path().join("in.wav"), dir.path().join("out.aiff"));
    let data = noise(4 * 1_000);
    let mut bytes = riff(&[fmt_chunk(&pcm(2, 44_100, 16)), chunk(b"data", &data)]);
    bytes[4..8].copy_from_slice(&u32::MAX.to_le_bytes());
    let at = bytes.len() - data.len() - 4;
    bytes[at..at + 4].copy_from_slice(&u32::MAX.to_le_bytes());
    std::fs::write(&wav, bytes).unwrap();
    convert_wav_to_aiff(s(&wav), s(&aiff)).unwrap();
    let plain = dir.path().join("plain.wav");
    write_wav(&plain, &pcm(2, 44_100, 16), &data);
    assert!(decode(&plain) == decode(&aiff));
}

#[test]
fn converted_file_keeps_the_same_identity() {
    let dir = tempdir().unwrap();
    let (wav, aiff) = (dir.path().join("in.wav"), dir.path().join("out.aiff"));
    write_wav(&wav, &pcm(1, 44_100, 16), &tone_i16(220.0, 3.0, 44_100));
    convert_wav_to_aiff(s(&wav), s(&aiff)).unwrap();
    let (a, b) = (probe(s(&wav)), probe(s(&aiff)));
    assert_eq!(b.format, "aiff");
    assert_eq!(a.pcm_sha256, b.pcm_sha256);
    assert_eq!(a.identity_hint, b.identity_hint);
}

#[test]
fn refuses_what_it_cannot_convert_losslessly_and_leaves_nothing_behind() {
    let dir = tempdir().unwrap();
    let good = riff(&[fmt_chunk(&pcm(2, 44_100, 16)), chunk(b"data", &noise(400))]);
    let cases: Vec<(&str, Vec<u8>)> = vec![
        ("float", riff(&[fmt_chunk(&Fmt { tag: 3, channels: 2, rate: 44_100, bits: 32 }), chunk(b"data", &noise(800))])),
        ("extensible float", riff(&[extensible_chunk(&Fmt { tag: 3, channels: 2, rate: 44_100, bits: 32 }), chunk(b"data", &noise(800))])),
        ("8-bit", riff(&[fmt_chunk(&pcm(1, 44_100, 8)), chunk(b"data", &noise(401))])),
        ("surround", riff(&[fmt_chunk(&pcm(6, 44_100, 16)), chunk(b"data", &noise(1_200))])),
        ("truncated", good[..good.len() - 100].to_vec()),
        ("no data", riff(&[fmt_chunk(&pcm(2, 44_100, 16))])),
        ("empty data", riff(&[fmt_chunk(&pcm(2, 44_100, 16)), chunk(b"data", &[])])),
        ("not wav", b"not audio".to_vec()),
    ];
    for (name, bytes) in cases {
        let (wav, aiff) = (dir.path().join("in.wav"), dir.path().join("out.aiff"));
        std::fs::write(&wav, &bytes).unwrap();
        assert!(convert_wav_to_aiff(s(&wav), s(&aiff)).is_err(), "{name} should be refused");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1, "{name} left a file behind");
        assert_eq!(std::fs::read(&wav).unwrap(), bytes, "{name} changed the source");
    }
}

#[test]
fn never_overwrites_an_existing_file() {
    let dir = tempdir().unwrap();
    let (wav, aiff) = (dir.path().join("in.wav"), dir.path().join("out.aiff"));
    write_wav(&wav, &pcm(2, 44_100, 16), &noise(400));
    std::fs::write(&aiff, b"precious").unwrap();
    assert!(convert_wav_to_aiff(s(&wav), s(&aiff)).is_err());
    assert_eq!(std::fs::read(&aiff).unwrap(), b"precious");
}
