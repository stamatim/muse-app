mod common;

use common::*;
use lofty::file::TaggedFileExt;
use muse_identity::{convert_wav_to_aiff, probe, read_cover, read_tags, remove_cover, write_cover, write_tags, AudioTags};
use std::path::{Path, PathBuf};
use tempfile::{tempdir, TempDir};

const JPEG: &[u8] = &[0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9];

fn files(dir: &TempDir) -> Vec<PathBuf> {
    let (mp3_path, wav, aiff) = (dir.path().join("a.mp3"), dir.path().join("a.wav"), dir.path().join("a.aiff"));
    mp3(&mp3_path);
    write_wav(&wav, &pcm(1, 44_100, 16), &tone_i16(220.0, 3.0, 44_100));
    convert_wav_to_aiff(wav.to_str().unwrap(), aiff.to_str().unwrap()).unwrap();
    vec![mp3_path, wav, aiff]
}

fn full() -> AudioTags {
    AudioTags {
        title: Some("Nachtbus (Extended Mix)".into()),
        artist: Some("Dusk, Ünal".into()),
        album_artist: Some("Dusk".into()),
        album: Some("Démos".into()),
        date: Some("2026-11-29".into()),
        genres: Some("Minimal, Techno".into()),
        remixer: Some("A Friend".into()),
        label: Some("Workshop".into()),
        isrc: Some("GBKPL2612345".into()),
        catalog_number: Some("WRK-001".into()),
        ..AudioTags::default()
    }
}

fn s(path: &Path) -> &str {
    path.to_str().unwrap()
}

#[test]
fn every_field_and_the_cover_round_trip() {
    let dir = tempdir().unwrap();
    for path in files(&dir) {
        write_tags(s(&path), &full()).unwrap();
        write_cover(s(&path), "image/jpeg", JPEG).unwrap();
        assert_eq!(read_tags(s(&path)).unwrap(), AudioTags { has_cover: true, ..full() }, "{path:?}");
        let cover = read_cover(s(&path)).unwrap().unwrap();
        assert_eq!((cover.mime.as_str(), cover.bytes.as_slice()), ("image/jpeg", JPEG), "{path:?}");
    }
}

#[test]
fn rewriting_tags_keeps_the_cover_and_clears_absent_fields() {
    let dir = tempdir().unwrap();
    for path in files(&dir) {
        write_tags(s(&path), &full()).unwrap();
        write_cover(s(&path), "image/jpeg", JPEG).unwrap();
        let next = AudioTags { title: Some("Only".into()), ..AudioTags::default() };
        write_tags(s(&path), &next).unwrap();
        assert_eq!(read_tags(s(&path)).unwrap(), AudioTags { has_cover: true, ..next }, "{path:?}");
    }
}

#[test]
fn replacing_the_cover_leaves_one_picture() {
    let dir = tempdir().unwrap();
    for path in files(&dir) {
        write_cover(s(&path), "image/jpeg", JPEG).unwrap();
        write_cover(s(&path), "image/png", &[0x89, 0x50, 9]).unwrap();
        let tagged = lofty::probe::Probe::open(&path).unwrap().read().unwrap();
        let pictures: usize = tagged.tags().iter().map(|tag| tag.pictures().len()).sum();
        assert_eq!(pictures, 1, "{path:?}");
        assert_eq!(read_cover(s(&path)).unwrap().unwrap().mime, "image/png");
    }
}

#[test]
fn removing_the_cover_keeps_the_tags_and_the_audio() {
    let dir = tempdir().unwrap();
    for path in files(&dir) {
        write_tags(s(&path), &full()).unwrap();
        let audio = probe(s(&path)).pcm_sha256;
        write_cover(s(&path), "image/jpeg", JPEG).unwrap();
        remove_cover(s(&path)).unwrap();
        assert!(read_cover(s(&path)).unwrap().is_none(), "{path:?}");
        assert_eq!(read_tags(s(&path)).unwrap(), full(), "{path:?}");
        assert_eq!(probe(s(&path)).pcm_sha256, audio, "{path:?}");
    }
}

#[test]
fn fields_outside_the_fixed_set_are_left_alone() {
    let dir = tempdir().unwrap();
    for path in files(&dir) {
        write_tags(s(&path), &full()).unwrap();
        let mut tagged = lofty::probe::Probe::open(&path).unwrap().read().unwrap();
        let tag = tagged.primary_tag_mut().unwrap();
        for (key, value) in [
            (lofty::tag::ItemKey::TrackNumber, "3"),
            (lofty::tag::ItemKey::InitialKey, "8A"),
            (lofty::tag::ItemKey::IntegerBpm, "128"),
            (lofty::tag::ItemKey::Comment, "from Dusk"),
        ] {
            tag.insert_text(key, value.into());
        }
        lofty::file::AudioFile::save_to_path(&tagged, &path, Default::default()).unwrap();
        write_tags(s(&path), &full()).unwrap();
        let read = read_tags(s(&path)).unwrap();
        assert_eq!(read.track_number.as_deref(), Some("3"), "{path:?}");
        assert_eq!(read.key.as_deref(), Some("8A"), "{path:?}");
        assert_eq!(read.bpm.as_deref(), Some("128"), "{path:?}");
        let tagged = lofty::probe::Probe::open(&path).unwrap().read().unwrap();
        let comment = tagged.primary_tag().unwrap().get_string(&lofty::tag::ItemKey::Comment);
        assert_eq!(comment, Some("from Dusk"), "{path:?}");
    }
}

#[test]
fn tagging_and_renaming_do_not_change_identity() {
    let dir = tempdir().unwrap();
    for path in files(&dir) {
        let before = probe(s(&path));
        write_tags(s(&path), &full()).unwrap();
        write_cover(s(&path), "image/jpeg", JPEG).unwrap();
        let renamed = dir.path().join(format!("renamed.{}", path.extension().unwrap().to_str().unwrap()));
        std::fs::rename(&path, &renamed).unwrap();
        let after = probe(s(&renamed));
        assert!(before.playable && after.playable, "{path:?}");
        assert!(!before.fingerprint.is_empty(), "{path:?}");
        assert_eq!(before.pcm_sha256, after.pcm_sha256, "{path:?}");
        assert_eq!(before.identity_hint, after.identity_hint, "{path:?}");
    }
}

#[test]
fn a_tagged_aiff_is_the_same_work_as_its_wav_at_every_depth() {
    for bits in [16u16, 24, 32] {
        for channels in [1u16, 2] {
            let dir = tempdir().unwrap();
            let (wav, aiff) = (dir.path().join("a.wav"), dir.path().join("a.aiff"));
            // An odd frame count, so 24-bit mono also needs the pad byte.
            let data = noise(88_201 * channels as usize * bits as usize / 8);
            write_wav(&wav, &pcm(channels, 44_100, bits), &data);
            convert_wav_to_aiff(s(&wav), s(&aiff)).unwrap();
            write_tags(s(&aiff), &full()).unwrap();
            let (a, b) = (probe(s(&wav)), probe(s(&aiff)));
            assert_eq!(a.pcm_sha256, b.pcm_sha256, "{bits}-bit {channels}ch");
            assert_eq!(a.identity_hint, b.identity_hint, "{bits}-bit {channels}ch");
            assert_eq!(a.duration_secs, b.duration_secs, "{bits}-bit {channels}ch");
        }
    }
}

#[test]
fn a_new_cover_wins_over_pictures_already_there_and_keeps_them() {
    use lofty::config::WriteOptions;
    use lofty::file::AudioFile;
    use lofty::picture::{MimeType, Picture, PictureType};

    let dir = tempdir().unwrap();
    for path in files(&dir) {
        write_tags(s(&path), &full()).unwrap();
        let mut tagged = lofty::read_from_path(&path).unwrap();
        let tag = tagged.primary_tag_mut().unwrap();
        for (kind, byte) in [(PictureType::CoverBack, 1u8), (PictureType::Other, 2)] {
            tag.push_picture(Picture::new_unchecked(kind, Some(MimeType::Jpeg), None, vec![byte; 8]));
        }
        tagged.save_to_path(&path, WriteOptions::default()).unwrap();
        assert_eq!(read_cover(s(&path)).unwrap().unwrap().bytes, vec![1; 8], "no front cover yet: {path:?}");

        write_cover(s(&path), "image/jpeg", JPEG).unwrap();
        assert_eq!(read_cover(s(&path)).unwrap().unwrap().bytes, JPEG, "{path:?}");
        let tagged = lofty::read_from_path(&path).unwrap();
        let kinds: Vec<_> = tagged.primary_tag().unwrap().pictures().iter().map(|p| p.pic_type()).collect();
        assert_eq!(kinds, [PictureType::CoverFront, PictureType::CoverBack, PictureType::Other], "{path:?}");
    }
}

fn id3_frame(id: &[u8; 4], text: &[u8]) -> Vec<u8> {
    let mut frame = id.to_vec();
    frame.extend([0, 0, 0, text.len() as u8 + 1, 0, 0, 3]);
    frame.extend(text);
    frame
}

/// An ID3v2.4 tag, which separates several values with a NUL.
fn mp3_with_several_values(path: &Path) {
    mp3(path);
    let audio = std::fs::read(path).unwrap();
    let size = audio[6..10].iter().fold(0, |size, byte| size << 7 | *byte as usize);
    let frames = [id3_frame(b"TPE1", b"Dusk\0Saule"), id3_frame(b"TCON", b"House\0Techno")].concat();
    let mut out = b"ID3\x04\0\0\0\0\0".to_vec();
    out.push(frames.len() as u8);
    out.extend(frames);
    out.extend(&audio[10 + size..]);
    std::fs::write(path, out).unwrap();
}

#[test]
fn several_values_are_read_as_one_and_survive_every_write() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("a.mp3");
    mp3_with_several_values(&path);
    let check = |after: &str| {
        let tags = read_tags(s(&path)).unwrap();
        assert_eq!(tags.artist.as_deref(), Some("Dusk, Saule"), "{after}");
        assert_eq!(tags.genres.as_deref(), Some("House, Techno"), "{after}");
    };
    check("nothing");
    write_cover(s(&path), "image/jpeg", JPEG).unwrap();
    check("a cover");
    mp3_with_several_values(&path);
    let tags = read_tags(s(&path)).unwrap();
    write_tags(s(&path), &AudioTags { title: Some("Nachtbus".into()), ..tags }).unwrap();
    check("a title");
    mp3_with_several_values(&path);
    remove_cover(s(&path)).unwrap();
    check("no cover");
}

#[test]
fn a_cleared_field_is_gone_wherever_it_was_read_from() {
    use lofty::tag::ItemKey;
    let dir = tempdir().unwrap();
    for path in files(&dir) {
        write_tags(s(&path), &full()).unwrap();
        let mut tagged = lofty::read_from_path(&path).unwrap();
        let tag = tagged.primary_tag_mut().unwrap();
        tag.remove_key(&ItemKey::RecordingDate);
        tag.insert_text(ItemKey::ReleaseDate, "1998-01-01".into());
        lofty::file::AudioFile::save_to_path(&tagged, &path, Default::default()).unwrap();
        assert_eq!(read_tags(s(&path)).unwrap().date.as_deref(), Some("1998-01-01"), "{path:?}");

        write_tags(s(&path), &AudioTags { label: None, date: None, ..full() }).unwrap();
        let read = read_tags(s(&path)).unwrap();
        assert_eq!((read.label, read.date), (None, None), "{path:?}");
    }
}

#[test]
fn links_a_downloader_left_are_read_but_never_written() {
    let dir = tempdir().unwrap();
    let spotify = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC";
    let all = files(&dir);
    for path in &all {
        let mut tagged = lofty::probe::Probe::open(path).unwrap().read().unwrap();
        if tagged.primary_tag().is_none() {
            tagged.insert_tag(lofty::tag::Tag::new(tagged.primary_tag_type()));
        }
        let tag = tagged.primary_tag_mut().unwrap();
        tag.insert(lofty::tag::TagItem::new(
            lofty::tag::ItemKey::AudioSourceUrl,
            lofty::tag::ItemValue::Locator(spotify.into()),
        ));
        tag.insert_text(lofty::tag::ItemKey::Comment, "https://music.youtube.com/watch?v=x".into());
        lofty::file::AudioFile::save_to_path(&tagged, path, Default::default()).unwrap();
        let links = read_tags(s(path)).unwrap().links;
        assert!(links.contains(&"https://music.youtube.com/watch?v=x".to_string()), "{path:?} {links:?}");
        write_tags(s(path), &full()).unwrap();
        assert_eq!(read_tags(s(path)).unwrap().links, links, "{path:?}");
    }
    // Only ID3 has a frame for where the audio came from.
    let mp3 = &all[0];
    let mut tagged = lofty::probe::Probe::open(mp3).unwrap().read().unwrap();
    let tag = tagged.primary_tag_mut().unwrap();
    tag.insert(lofty::tag::TagItem::new(
        lofty::tag::ItemKey::AudioSourceUrl,
        lofty::tag::ItemValue::Locator(spotify.into()),
    ));
    lofty::file::AudioFile::save_to_path(&tagged, mp3, Default::default()).unwrap();
    assert_eq!(read_tags(s(mp3)).unwrap().links.first().map(String::as_str), Some(spotify));
}
