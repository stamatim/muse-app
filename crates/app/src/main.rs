use std::env;

use gpui_kit::{
    application, assets, init, open_window, px, size, AppContext as _, Bounds, Point, WindowBounds,
    WindowOptions,
};
use muse_domain::{default_queue_path, read_app_settings, AppSettings, IndexCache};
use muse_kit::{
    apply_muse_theme, cache_path, default_settings_path, init_app, open_library_from_settings,
    parse_cli_vault, resolve_vault, settings_vault_path_raw, LibraryApp, LibraryOpen,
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

    let settings_path = default_settings_path();
    let queue_path = default_queue_path(Some(&settings_path));
    let (disk_settings, settings_writable, load_warning) = match read_app_settings(&settings_path) {
        Ok(loaded) => (loaded.settings, true, loaded.warning),
        Err(err) => {
            eprintln!("muse-kit: {err}");
            (AppSettings::default(), false, None)
        }
    };
    if let Some(warning) = &load_warning {
        eprintln!("muse-kit: {warning}");
    }
    // CLI/env vault is session-only. Persistable settings stay as on disk so a
    // volume/mute write cannot clobber gpuix vaultPath during the transition.
    let mut open_settings = disk_settings.clone();
    if let Some(vault) = &resolved {
        open_settings.vault_path = Some(vault.path.to_string_lossy().into_owned());
    }
    let settings_path = settings_writable.then_some(settings_path);

    let (open, vault_label) = match &resolved {
        Some(vault) => {
            let via = vault.source.as_str();
            let label = format!("{}  ·  {via}", vault.path.display());
            match open_library_from_settings(&open_settings) {
                Ok(library) => (
                    LibraryOpen {
                        cache: library.cache,
                        settings: disk_settings,
                        vault_label: label.clone(),
                        open_error: None,
                        enable_player: true,
                        queue_path: Some(queue_path.clone()),
                        settings_path: settings_path.clone(),
                        opened_vault: Some(vault.path.clone()),
                    },
                    label,
                ),
                Err(err) => {
                    let cache = cache_path(&vault.path);
                    let message = format!("{err} ({})", cache.display());
                    eprintln!("muse-kit: {message}");
                    (
                        LibraryOpen {
                            cache: IndexCache::memory().expect("memory cache"),
                            settings: disk_settings,
                            vault_label: label.clone(),
                            open_error: Some(message),
                            enable_player: true,
                            queue_path: None,
                            settings_path,
                            opened_vault: Some(vault.path.clone()),
                        },
                        label,
                    )
                }
            }
        }
        None => (
            LibraryOpen {
                cache: IndexCache::memory().expect("memory cache"),
                settings: disk_settings,
                vault_label:
                    "No vault. Pass a path, set MUSE_VAULT, or add vaultPath to Muse settings.json."
                        .into(),
                open_error: None,
                enable_player: true,
                queue_path: Some(queue_path),
                settings_path,
                opened_vault: None,
            },
            String::new(),
        ),
    };
    let _ = vault_label;

    application().with_assets(assets::Assets).run(move |cx| {
        init(cx);
        init_app(cx);
        apply_muse_theme(cx);
        open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(Bounds {
                    origin: Point::new(px(80.), px(60.)),
                    size: size(px(1280.), px(800.)),
                })),
                ..Default::default()
            },
            cx,
            move |window, cx| cx.new(|cx| LibraryApp::from_open(open, window, cx)),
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
muse-kit — gpui-kit library window for Muse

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
