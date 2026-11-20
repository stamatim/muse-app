//! Production window entry with deterministic test bounds.
#![allow(dead_code)]

use gpui_kit::base::Root;
use gpui_kit::{
    px, size, App, AppContext as _, Bounds, Entity, Point, Render, TestAppContext, Window,
    WindowBounds, WindowHandle, WindowOptions,
};
use muse_kit::{
    apply_muse_theme, open_library_from_settings, AppSettings, LibraryApp, LibraryOpen, Room, Track,
};

pub fn boot(cx: &mut TestAppContext) {
    cx.update(|cx| {
        gpui_kit::init(cx);
        muse_kit::init_app(cx);
        apply_muse_theme(cx);
    });
}

pub fn open_window<V: Render>(
    cx: &mut TestAppContext,
    build: impl FnOnce(&mut Window, &mut App) -> Entity<V>,
) -> (WindowHandle<Root>, Entity<V>) {
    cx.update(|cx| {
        let bounds = Bounds {
            origin: Point::default(),
            size: size(px(1600.), px(900.)),
        };
        let (window, content) = gpui_kit::open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                ..Default::default()
            },
            cx,
            build,
        )
        .expect("open test window");
        (window.downcast::<Root>().expect("Base Root"), content)
    })
}

pub fn open_library(
    cx: &mut TestAppContext,
    tracks: Vec<Track>,
) -> (WindowHandle<Root>, Entity<LibraryApp>) {
    boot(cx);
    open_window(cx, |window, cx| {
        cx.new(|cx| LibraryApp::new(tracks, "fixture vault", window, cx))
    })
}

pub fn fixture_tracks() -> Vec<Track> {
    vec![
        Track::from_parts(
            "/charlie.flac",
            Some("Charlie".into()),
            Some("Cee".into()),
            Some("Third".into()),
            Some(140.0),
            Some("Am".into()),
            180.0,
            "flac",
            44100,
            24,
            "flac",
        ),
        Track::from_parts(
            "/alpha.wav",
            Some("Alpha".into()),
            Some("Aye".into()),
            Some("First".into()),
            Some(120.0),
            Some("8A".into()),
            90.0,
            "wav",
            48000,
            16,
            "pcm",
        ),
        Track::from_parts(
            "/bravo.aiff",
            Some("Bravo".into()),
            Some("Bee".into()),
            Some("Second".into()),
            Some(128.0),
            Some("F#m".into()),
            240.0,
            "aiff",
            44100,
            24,
            "pcm",
        ),
    ]
}

pub fn room_tracks() -> Vec<Track> {
    vec![
        Track::from_parts(
            "/inbox.wav",
            Some("Inbox Song".into()),
            Some("In".into()),
            Some("One".into()),
            Some(100.0),
            Some("8A".into()),
            60.0,
            "wav",
            44100,
            16,
            "pcm",
        )
        .with_room(Room::Inbox),
        Track::from_parts(
            "/kept.flac",
            Some("Kept Song".into()),
            Some("Kay".into()),
            Some("Two".into()),
            Some(110.0),
            Some("9A".into()),
            80.0,
            "flac",
            44100,
            24,
            "flac",
        )
        .with_room(Room::Collection),
        Track::from_parts(
            "/booth.aiff",
            Some("Booth Song".into()),
            Some("Dee".into()),
            Some("Three".into()),
            Some(122.0),
            Some("5A".into()),
            90.0,
            "aiff",
            44100,
            24,
            "pcm",
        )
        .with_room(Room::Dj),
        Track::from_parts(
            "/cold.wav",
            Some("Cold Song".into()),
            Some("Cee".into()),
            Some("Four".into()),
            Some(90.0),
            Some("1A".into()),
            70.0,
            "wav",
            44100,
            16,
            "pcm",
        )
        .with_room(Room::Cold),
    ]
}

pub fn open_vault(
    cx: &mut TestAppContext,
    settings: AppSettings,
) -> (WindowHandle<Root>, Entity<LibraryApp>) {
    let library = open_library_from_settings(&settings).expect("open vault");
    let vault = settings.vault_path.as_deref().map(std::path::PathBuf::from);
    boot(cx);
    open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache: library.cache,
                    settings,
                    vault_label: "vault".into(),
                    open_error: None,
                    enable_player: false,
                    queue_path: None,
                    settings_path: None,
                    opened_vault: vault,
                },
                window,
                cx,
            )
        })
    })
}

pub fn sine_wav(path: &std::path::Path, freq: f64, seconds: f64) {
    let sample_rate = 44100u32;
    let n = (sample_rate as f64 * seconds) as usize;
    let mut data = Vec::with_capacity(n * 2);
    for i in 0..n {
        let sample = (2.0 * std::f64::consts::PI * freq * i as f64 / sample_rate as f64).sin();
        let amp = (sample * 0.4 * 32767.0).round() as i16;
        data.extend_from_slice(&amp.to_le_bytes());
    }
    let mut header = [0u8; 44];
    header[0..4].copy_from_slice(b"RIFF");
    header[4..8].copy_from_slice(&(36 + data.len() as u32).to_le_bytes());
    header[8..12].copy_from_slice(b"WAVE");
    header[12..16].copy_from_slice(b"fmt ");
    header[16..20].copy_from_slice(&16u32.to_le_bytes());
    header[20..22].copy_from_slice(&1u16.to_le_bytes());
    header[22..24].copy_from_slice(&1u16.to_le_bytes());
    header[24..28].copy_from_slice(&sample_rate.to_le_bytes());
    header[28..32].copy_from_slice(&(sample_rate * 2).to_le_bytes());
    header[32..34].copy_from_slice(&2u16.to_le_bytes());
    header[34..36].copy_from_slice(&16u16.to_le_bytes());
    header[36..40].copy_from_slice(b"data");
    header[40..44].copy_from_slice(&(data.len() as u32).to_le_bytes());
    std::fs::write(path, [header.as_slice(), data.as_slice()].concat()).unwrap();
}
