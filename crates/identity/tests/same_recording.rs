mod common;

use common::*;
use muse_identity::{probe, same_work, ProbeResult};
use tempfile::tempdir;

const RATE: u32 = 11_025;
const FIXTURES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures");

/// Twelve seconds of drums, synths and a voice. `song.mp3` is the same recording at 48 kbps.
fn song() -> Vec<i16> {
    std::fs::read(format!("{FIXTURES}/song.wav")).unwrap()[44..]
        .chunks_exact(2)
        .map(|b| i16::from_le_bytes([b[0], b[1]]))
        .collect()
}

fn probe_samples(samples: &[i16]) -> ProbeResult {
    let dir = tempdir().unwrap();
    let path = dir.path().join("x.wav");
    let data: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
    write_wav(&path, &pcm(1, RATE, 16), &data);
    probe(path.to_str().unwrap())
}

fn same(a: &ProbeResult, b: &ProbeResult) -> bool {
    assert!(a.playable && b.playable);
    let there = same_work(a, b);
    assert_eq!(there, same_work(b, a), "the order must not matter");
    there
}

fn at(secs: f64) -> usize {
    (secs * RATE as f64) as usize
}

#[test]
fn an_mp3_of_the_same_recording() {
    let mp3 = probe(&format!("{FIXTURES}/song.mp3"));
    let wav = probe(&format!("{FIXTURES}/song.wav"));
    assert_ne!(wav.pcm_sha256, mp3.pcm_sha256);
    assert!(same(&wav, &mp3));
}

#[test]
fn a_louder_copy_is_the_same() {
    let louder: Vec<i16> = song().iter().map(|s| (f64::from(*s) * 0.8) as i16).collect();
    assert!(same(&probe_samples(&song()), &probe_samples(&louder)));
}

#[test]
fn silence_added_at_either_end_is_the_same() {
    let silence = vec![0; at(1.0)];
    assert!(same(&probe_samples(&song()), &probe_samples(&[silence.clone(), song()].concat())));
    assert!(same(&probe_samples(&song()), &probe_samples(&[song(), silence].concat())));
}

#[test]
fn a_shorter_edit_is_different() {
    // Long enough that what they share would do on its own.
    let long = [song(), song()].concat();
    assert!(!same(&probe_samples(&long), &probe_samples(&long[..at(21.0)])));
    assert!(!same(&probe_samples(&long), &probe_samples(&long[at(3.0)..])));
}

#[test]
fn a_clean_edit_with_two_words_muted_is_different() {
    let mut clean = song();
    clean[at(6.0)..at(6.8)].fill(0);
    assert!(!same(&probe_samples(&song()), &probe_samples(&clean)));
}

#[test]
fn a_new_mixdown_with_one_soft_note_added_is_different() {
    let mut mixdown = song();
    for (i, sample) in mixdown.iter_mut().enumerate().skip(at(5.0)).take(at(1.5)) {
        let note = (2.0 * std::f64::consts::PI * 660.0 * i as f64 / f64::from(RATE)).sin();
        *sample = sample.saturating_add((note * 2_200.0) as i16);
    }
    assert!(!same(&probe_samples(&song()), &probe_samples(&mixdown)));
}

#[test]
fn a_change_in_one_passage_is_different() {
    let mut other = song();
    let passage = other[at(1.0)..at(3.0)].to_vec();
    other[at(8.0)..at(10.0)].copy_from_slice(&passage);
    assert!(!same(&probe_samples(&song()), &probe_samples(&other)));
}

#[test]
fn another_song_is_different() {
    let backwards: Vec<i16> = song().into_iter().rev().collect();
    assert!(!same(&probe_samples(&song()), &probe_samples(&backwards)));
}

#[test]
fn steady_tones_and_silence_are_only_the_same_sample_for_sample() {
    let tone = |freq: f64| -> Vec<i16> {
        tone_i16(freq, 20.0, RATE).chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect()
    };
    assert!(same(&probe_samples(&tone(440.0)), &probe_samples(&tone(440.0))));
    assert!(!same(&probe_samples(&tone(440.0)), &probe_samples(&tone(450.0))));
    assert!(!same(&probe_samples(&vec![0; at(20.0)]), &probe_samples(&vec![1; at(20.0)])));
}

#[test]
fn too_little_audio_is_only_the_same_sample_for_sample() {
    let short = &song()[..at(8.5)];
    let quieter: Vec<i16> = short.iter().map(|s| s / 2).collect();
    assert!(same(&probe_samples(short), &probe_samples(short)));
    assert!(!same(&probe_samples(short), &probe_samples(&quieter)));
}
