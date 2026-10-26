use std::env;

use gpui_kit::{
    application, assets, init, open_window, px, size, AppContext as _, Bounds, Point, WindowBounds,
    WindowOptions,
};
use muse_kit::{
    apply_muse_theme, cache_path, load_tracks, parse_cli_vault, resolve_vault, LibraryApp, VaultSource,
};

fn main() {
    let cli = match parse_cli_vault(env::args()) {
        Ok(path) => path,
        Err(err) if err == "help" => {
            print_help();
            return;
        }
        Err(err) => {
            eprintln!("muse-kit: {err}");
            std::process::exit(2);
        }
    };

    let resolved = resolve_vault(cli);
    let (tracks, vault_label) = match &resolved {
        Some(vault) => {
            let cache = cache_path(&vault.path);
            match load_tracks(&cache) {
                Ok(tracks) => {
                    let via = match vault.source {
                        VaultSource::Cli => "cli",
                        VaultSource::Env => "MUSE_VAULT",
                        VaultSource::Settings => "settings.json",
                    };
                    (tracks, format!("{}  ·  {via}", vault.path.display()))
                }
                Err(err) => {
                    eprintln!("muse-kit: {} ({})", err, cache.display());
                    (
                        Vec::new(),
                        format!("{}  ·  cache unreadable", vault.path.display()),
                    )
                }
            }
        }
        None => (
            Vec::new(),
            "No vault. Pass a path, set MUSE_VAULT, or add vaultPath to Muse settings.json.".into(),
        ),
    };

    application().with_assets(assets::Assets).run(move |cx| {
        init(cx);
        apply_muse_theme(cx);

        let tracks = tracks.clone();
        let vault_label = vault_label.clone();
        open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(Bounds {
                    origin: Point::new(px(80.), px(60.)),
                    size: size(px(1280.), px(800.)),
                })),
                ..Default::default()
            },
            cx,
            move |window, cx| cx.new(|cx| LibraryApp::new(tracks, vault_label, window, cx)),
        )
        .expect("open Muse Kit window");
    });
}

fn print_help() {
    eprintln!(
        "\
muse-kit — read-only gpui-kit spike of the Muse library

Usage:
  cargo run -p muse-kit -- /path/to/vault
  cargo run -p muse-kit -- --vault /path/to/vault
  MUSE_VAULT=/path/to/vault cargo run -p muse-kit

Reads {{vault}}/.muse/cache.sqlite. If no vault is given, uses vaultPath from
Muse settings.json (macOS: ~/Library/Application Support/Muse/settings.json)."
    );
}
