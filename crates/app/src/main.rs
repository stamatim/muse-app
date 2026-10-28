use std::env;

use gpui_kit::{
    application, assets, init, open_window, px, size, AppContext as _, Bounds, Point, WindowBounds,
    WindowOptions,
};
use muse_kit::{
    apply_muse_theme, cache_path, default_settings_path, open_vault_tracks, parse_cli_vault,
    resolve_vault, settings_vault_path_raw, LibraryApp, VaultSource,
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
    log_vault(&resolved);

    let (tracks, vault_label, open_error) = match &resolved {
        Some(vault) => {
            let via = vault.source.as_str();
            let label = format!("{}  ·  {via}", vault.path.display());
            match open_vault_tracks(&vault.path) {
                Ok(tracks) => (tracks, label, None),
                Err(err) => {
                    let cache = cache_path(&vault.path);
                    let message = format!("{err} ({})", cache.display());
                    eprintln!("muse-kit: {message}");
                    (Vec::new(), label, Some(message))
                }
            }
        }
        None => (
            Vec::new(),
            "No vault. Pass a path, set MUSE_VAULT, or add vaultPath to Muse settings.json.".into(),
            None,
        ),
    };

    application().with_assets(assets::Assets).run(move |cx| {
        init(cx);
        apply_muse_theme(cx);

        let tracks = tracks.clone();
        let vault_label = vault_label.clone();
        let open_error = open_error.clone();
        open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(Bounds {
                    origin: Point::new(px(80.), px(60.)),
                    size: size(px(1280.), px(800.)),
                })),
                ..Default::default()
            },
            cx,
            move |window, cx| {
                cx.new(|cx| match open_error {
                    Some(error) => {
                        LibraryApp::with_open_error(tracks, vault_label, error, window, cx)
                    }
                    None => LibraryApp::new(tracks, vault_label, window, cx),
                })
            },
        )
        .expect("open Muse Kit window");
    });
}

fn log_vault(resolved: &Option<muse_kit::ResolvedVault>) {
    match resolved {
        Some(vault) => {
            eprintln!(
                "muse-kit: vault={} source={}",
                vault.path.display(),
                vault.source.as_str()
            );
        }
        None => eprintln!("muse-kit: vault=(none)"),
    }

    if let Some(raw) = settings_vault_path_raw(&default_settings_path()) {
        let from_settings = muse_domain::resolve_path(&raw);
        let differs = match resolved {
            Some(vault) => from_settings != vault.path,
            None => true,
        };
        if differs {
            eprintln!("muse-kit: settings.json vaultPath={raw}");
        }
    }
}

fn print_help() {
    eprintln!(
        "\
muse-kit — read-only gpui-kit spike of the Muse library

Usage:
  cargo run -p muse-kit -- /path/to/vault
  cargo run -p muse-kit -- --vault /path/to/vault
  MUSE_VAULT=/path/to/vault cargo run -p muse-kit

Opens {{vault}} the same way the gpuix app does: creates .muse/ and works/ if
missing, opens cache.sqlite read-write (creating it), migrates the schema, and
indexes audio when the cache is empty. `~`, relative, and trailing-slash paths
are resolved. If no vault is given, uses vaultPath from Muse settings.json
(macOS: ~/Library/Application Support/Muse/settings.json)."
    );
}
