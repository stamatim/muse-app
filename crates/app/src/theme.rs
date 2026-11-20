//! Map Stamati design-system dark tokens onto gpui-kit.
//!
//! Hex values match `apps/desktop/src/theme.generated.ts` `dsHex.dark`, which
//! is generated from `design/ds-snapshot/tokens.css` (the in-repo snapshot of
//! `stamatim/design-system`). Kit has no CSS-variable importer; this mapping
//! is the token file, rewritten as `ThemeColor` fields.

use gpui_kit::component::{Theme, ThemeColor, ThemeMode};
use gpui_kit::{px, rgb, Anchor, App, Hsla, Rgba};

/// Muse dark hex from `theme.generated.ts` `dsHex.dark`.
const BACKGROUND: u32 = 0x0b0d13;
const FOREGROUND: u32 = 0xf8fafe;
const CARD: u32 = 0x14171e;
const PRIMARY: u32 = 0xdbdee5;
const PRIMARY_FOREGROUND: u32 = 0x0b0d13;
const SECONDARY: u32 = 0x23262d;
const MUTED_FOREGROUND: u32 = 0xa1a5ac;
const DESTRUCTIVE: u32 = 0xff6467;
const BORDER: u32 = 0x393d45;
const BORDER_SUBTLE: u32 = 0x252930;
const INPUT: u32 = 0x656971;
const RING: u32 = 0x70737b;
const SIDEBAR: u32 = 0x14171e;
const SIDEBAR_PRIMARY: u32 = 0x1447e6;
const CHART_1: u32 = 0xd1d4da;
const CHART_2: u32 = 0x70737b;
const CHART_3: u32 = 0x4f5259;
const CHART_4: u32 = 0x3d4047;
const CHART_5: u32 = 0x23262d;
const SUCCESS: u32 = 0x6ed274;
const WARNING: u32 = 0xff9845;
const ERROR: u32 = 0xff756f;

/// Switch to dark, then overwrite Kit colors with Muse tokens.
///
/// `Theme::change` reloads the registered dark theme; colors must be written
/// in a second `Theme::update` so that load does not wipe them.
pub fn apply_muse_theme(cx: &mut App) {
    Theme::change(ThemeMode::Dark, None, cx);
    Theme::update(cx, |theme| {
        theme.font_family = "Helvetica".into();
        theme.font_size = px(13.);
        theme.mono_font_family = "Menlo".into();
        theme.mono_font_size = px(12.);
        // Stamati `--radius` 0.625rem at a 16px root (`space::RADIUS_LG`).
        theme.radius = px(crate::space::RADIUS_LG);
        theme.radius_lg = px(crate::space::SPACE_4); // 16px large-surface radius
        theme.colors = muse_dark_colors();
        theme.notification.placement = Anchor::BottomRight;
        theme.notification.max_items = 3;
    });
}

pub fn muse_dark_colors() -> ThemeColor {
    let background = hex(BACKGROUND);
    let foreground = hex(FOREGROUND);
    let card = hex(CARD);
    let primary = hex(PRIMARY);
    let primary_fg = hex(PRIMARY_FOREGROUND);
    let secondary = hex(SECONDARY);
    let muted_fg = hex(MUTED_FOREGROUND);
    let destructive = hex(DESTRUCTIVE);
    let border = hex(BORDER);
    let subtle = hex(BORDER_SUBTLE);
    let input = hex(INPUT);
    let ring = hex(RING);
    let sidebar = hex(SIDEBAR);
    let accent_blue = hex(SIDEBAR_PRIMARY);
    // `fill.selection` in theme.ts: wash(background, sidebarPrimary, 0.22).
    let selection = mix(background, accent_blue, 0.22);
    let hover = mix(background, foreground, 0.06);

    let mut colors = ThemeColor::dark().as_ref().clone();
    colors.background = background;
    colors.foreground = foreground;
    colors.popover = card;
    colors.popover_foreground = foreground;
    colors.primary = primary;
    colors.primary_foreground = primary_fg;
    colors.primary_hover = mix(primary, background, 0.2);
    colors.primary_active = mix(primary, background, 0.3);
    colors.secondary = secondary;
    colors.secondary_foreground = foreground;
    colors.secondary_hover = mix(secondary, foreground, 0.08);
    colors.secondary_active = mix(secondary, foreground, 0.12);
    colors.muted = secondary;
    colors.muted_foreground = muted_fg;
    colors.accent = secondary;
    colors.accent_foreground = foreground;
    colors.border = border;
    colors.input = input;
    colors.ring = ring;
    colors.danger = destructive;
    colors.danger_foreground = foreground;
    colors.danger_hover = mix(background, destructive, 0.3);
    colors.danger_active = mix(background, destructive, 0.4);
    colors.sidebar = sidebar;
    colors.sidebar_foreground = foreground;
    colors.sidebar_primary = accent_blue;
    colors.sidebar_primary_foreground = foreground;
    colors.sidebar_accent = secondary;
    colors.sidebar_accent_foreground = foreground;
    colors.sidebar_border = subtle;
    colors.list = background;
    colors.list_even = card;
    colors.list_head = card;
    colors.list_hover = hover;
    colors.list_active = selection;
    colors.list_active_border = accent_blue;
    colors.table = background;
    colors.table_even = card;
    colors.table_head = card;
    colors.table_head_foreground = muted_fg;
    colors.table_hover = hover;
    colors.table_active = selection;
    colors.table_active_border = accent_blue;
    colors.table_row_border = subtle;
    colors.title_bar = background;
    colors.title_bar_border = subtle;
    colors.status_bar = card;
    colors.status_bar_border = subtle;
    colors.selection = selection;
    colors.chart_1 = hex(CHART_1);
    colors.chart_2 = hex(CHART_2);
    colors.chart_3 = hex(CHART_3);
    colors.chart_4 = hex(CHART_4);
    colors.chart_5 = hex(CHART_5);
    colors.success = hex(SUCCESS);
    colors.success_foreground = background;
    colors.warning = hex(WARNING);
    colors.warning_foreground = background;
    colors.danger = hex(ERROR);
    colors.red = hex(ERROR);
    colors.green = hex(SUCCESS);
    colors.yellow = hex(WARNING);
    colors.blue = accent_blue;
    colors.button = secondary;
    colors.button_foreground = foreground;
    colors.button_hover = mix(secondary, foreground, 0.08);
    colors.button_primary = primary;
    colors.button_primary_foreground = primary_fg;
    colors.button_primary_hover = mix(primary, background, 0.2);
    colors.scrollbar = subtle;
    colors.scrollbar_thumb = mix(subtle, foreground, 0.25);
    colors.window_border = border;
    colors
}

fn hex(value: u32) -> Hsla {
    rgb(value).into()
}

fn mix(a: Hsla, b: Hsla, t: f32) -> Hsla {
    let a: Rgba = a.into();
    let b: Rgba = b.into();
    let t = t.clamp(0.0, 1.0);
    Rgba {
        r: a.r + (b.r - a.r) * t,
        g: a.g + (b.g - a.g) * t,
        b: a.b + (b.b - a.b) * t,
        a: 1.0,
    }
    .into()
}
