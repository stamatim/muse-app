//! Waveform scrubber: painted-bounds seek mapping and 40px hit target.

mod common;

use gpui_kit::px;
use gpui_kit::test::TestWindowExt;
use gpui_kit::AppContext as _;
use muse_kit::{AppSettings, IndexCache, LibraryApp, LibraryOpen, Track};

fn silent_player() {
    unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
}

#[gpui_kit::test]
fn click_on_the_scrubber_seeks_from_painted_bounds(cx: &mut gpui_kit::TestAppContext) {
    silent_player();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tone.wav");
    common::sine_wav(&path, 220.0, 2.0);

    let cache = IndexCache::memory().unwrap();
    let track = Track::from_parts(
        path.to_string_lossy().into_owned(),
        Some("Tone".into()),
        Some("Aye".into()),
        None,
        Some(120.0),
        Some("8A".into()),
        2.0,
        "wav",
        44100,
        16,
        "pcm",
    );
    cache.upsert(&track.record).unwrap();

    common::boot(cx);
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache,
                    settings: AppSettings::default(),
                    vault_label: "scrub".into(),
                    open_error: None,
                    enable_player: true,
                },
                window,
                cx,
            )
        })
    });

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
            this.play_selected(window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        let scrubber = window.find("scrubber");
        assert!(scrubber.visible());
        assert!(
            scrubber.bounds().size.height >= px(40.),
            "seek hit target must stay at 40px, got {:?}",
            scrubber.bounds().size.height
        );
        let width = f32::from(scrubber.bounds().size.width);
        window.click_at("scrubber", gpui_kit::point(px(width * 0.25), px(20.)), cx);
        window.render_frame(cx);
        let progress = library.read(cx).player_progress();
        assert!(
            (progress - 0.25).abs() < 0.08,
            "click at 25% of the painted track should seek near 0.25, got {progress}"
        );
        window.click_at("scrubber", gpui_kit::point(px(width * 0.8), px(20.)), cx);
        window.render_frame(cx);
        let progress = library.read(cx).player_progress();
        assert!(
            (progress - 0.8).abs() < 0.08,
            "click at 80% of the painted track should seek near 0.8, got {progress}"
        );
        let mapped = library
            .read(cx)
            .scrub_ratio_at(f32::from(scrubber.bounds().origin.x) + width * 0.5);
        assert!(
            mapped.is_some_and(|ratio| (ratio - 0.5).abs() < 0.02),
            "ratio_from_pointer should use painted bounds, got {mapped:?}"
        );
    })
    .unwrap();
}
