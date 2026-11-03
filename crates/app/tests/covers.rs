//! Album art: placeholder fallback, sidecar, and embedded tags.

mod common;

use gpui_kit::test::TestWindowExt;
use gpui_kit::AppContext as _;
use muse_kit::{AppSettings, IndexCache, LibraryApp, LibraryOpen, Track};

const PNG_1X1: &[u8] = &[
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x50,
    0x0f, 0x00, 0x04, 0x85, 0x01, 0x80, 0xa1, 0x28, 0x63, 0x21, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45,
    0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];

#[gpui_kit::test]
fn missing_art_keeps_the_placeholder(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::fixture_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(window.find("cell-0-cover").visible());
        assert!(window.find("cell-0-cover-placeholder").visible());
        assert!(window.try_find("cell-0-cover-image").is_none());

        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
        });
        window.render_frame(cx);
        assert!(window.find("inspector-cover-placeholder").visible());
        assert!(window.try_find("inspector-cover-image").is_none());
        assert!(
            library.read(cx).cover_peek("/alpha.wav").is_none()
                || library.read(cx).cover_src(Some("/alpha.wav")).is_none()
        );
    })
    .unwrap();
}

#[gpui_kit::test]
fn sidecar_cover_replaces_the_placeholder(cx: &mut gpui_kit::TestAppContext) {
    let dir = tempfile::tempdir().unwrap();
    let audio = dir.path().join("night.wav");
    common::sine_wav(&audio, 220.0, 0.2);
    std::fs::write(dir.path().join("night.jpg"), PNG_1X1).unwrap();

    let cache = IndexCache::memory().unwrap();
    let path = audio.to_string_lossy().into_owned();
    let track = Track::from_parts(
        path.clone(),
        Some("Night".into()),
        Some("Bus".into()),
        None,
        Some(120.0),
        Some("8A".into()),
        0.2,
        "wav",
        44100,
        16,
        "pcm",
    );
    cache.upsert(&track.record).unwrap();

    common::boot(cx);
    let mut settings = AppSettings::default();
    settings.vault_path = Some(dir.path().to_string_lossy().into_owned());
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache,
                    settings,
                    vault_label: "covers".into(),
                    open_error: None,
                    enable_player: false,
                },
                window,
                cx,
            )
        })
    });
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(
            library.read(cx).cover_src(Some(&path)).is_some(),
            "sidecar cover should resolve off the UI thread"
        );
        assert!(window.find("cell-0-cover-image").visible());
        assert!(window.try_find("cell-0-cover-placeholder").is_none());
        assert!(window.find("inspector-cover-image").visible());
    })
    .unwrap();
}
