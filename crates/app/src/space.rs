//! Muse spacing, radius, and chrome measures for the Kit UI.
//!
//! The Stamati snapshot (`design/ds-snapshot/tokens.css`) ships `--radius`
//! (`0.625rem` → 10px at a 16px root) but no space scale. Kit uses the same
//! 4px `space` / `GAP` values as `apps/desktop/src/theme.ts` and `layout.ts`,
//! as pixels. Rem helpers (`px_4`, `gap_3`) follow `theme.font_size` (13px)
//! and would miss the scale.

/// 4px space scale (`apps/desktop/src/theme.ts` `space`).
pub const SPACE_0: f32 = 0.0;
pub const SPACE_1: f32 = 4.0;
pub const SPACE_2: f32 = 8.0;
pub const SPACE_3: f32 = 12.0;
pub const SPACE_4: f32 = 16.0;
pub const SPACE_5: f32 = 20.0;
pub const SPACE_6: f32 = 24.0;
pub const SPACE_8: f32 = 32.0;
pub const SPACE_10: f32 = 40.0;
pub const SPACE_12: f32 = 48.0;

/// Named gaps → space steps (`apps/desktop/src/layout.ts` `GAP`).
pub const GAP_NONE: f32 = SPACE_0;
pub const GAP_XS: f32 = SPACE_1;
pub const GAP_SM: f32 = SPACE_2;
pub const GAP_MD: f32 = SPACE_3;
pub const GAP_LG: f32 = SPACE_4;
pub const GAP_XL: f32 = SPACE_5;
pub const GAP_2XL: f32 = SPACE_6;

/// Nested control radius (`radius.md` = `--radius` × 0.8).
pub const RADIUS_MD: f32 = 8.0;
/// Stamati `--radius` at a 16px root (`radius.lg`).
pub const RADIUS_LG: f32 = 10.0;

/// Desktop hit floor (`measure.control`).
pub const HIT_TARGET: f32 = SPACE_10;

/// gpuix `Icon` default size in the sidebar row.
pub const ICON_SIZE: f32 = 15.0;

/// Sidebar layout matching `apps/desktop/src/library/sidebar.tsx`.
pub mod sidebar {
    use super::*;

    /// `measure.sidebar`.
    pub const WIDTH: f32 = 232.0;
    /// Outer padding on every side (`GAP.md`). Content never touches the pane edge.
    pub const PAD: f32 = GAP_MD;
    /// Horizontal pad on the brand block; equals item pad so the title aligns with icons.
    pub const HEADING_PAD_X: f32 = GAP_MD;
    /// Space below the caption, inside the heading group (`GAP.sm`).
    pub const HEADING_PAD_BOTTOM: f32 = GAP_SM;
    /// Gap between title and caption (`GAP.xs`).
    pub const HEADING_GAP: f32 = GAP_XS;
    /// Gap between the heading group and the room list (`GAP.sm` = 2× item gap).
    pub const GROUP_GAP: f32 = GAP_SM;
    /// Gap between room rows (`GAP.xs`).
    pub const ITEM_GAP: f32 = GAP_XS;
    /// Horizontal pad inside each room row (`GAP.md`).
    pub const ITEM_PAD_X: f32 = GAP_MD;
    /// Icon-to-label gap (`GAP.sm`).
    pub const ITEM_ICON_GAP: f32 = GAP_SM;
    /// Room row height and hit target.
    pub const ITEM_HEIGHT: f32 = HIT_TARGET;
    /// Selected / hover pill radius (`radius.md`, same as gpuix `SidebarRow`).
    pub const ITEM_RADIUS: f32 = RADIUS_MD;
    /// Sidebar glyph size (gpuix `Icon` default).
    pub const ICON_SIZE: f32 = super::ICON_SIZE;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn space_scale_matches_gpuix() {
        assert_eq!(GAP_XS, 4.0);
        assert_eq!(GAP_SM, 8.0);
        assert_eq!(GAP_MD, 12.0);
        assert_eq!(GAP_LG, 16.0);
        assert_eq!(GAP_XL, 20.0);
        assert_eq!(GAP_2XL, 24.0);
        assert_eq!(RADIUS_MD, 8.0);
        assert_eq!(RADIUS_LG, 10.0);
        assert_eq!(HIT_TARGET, 40.0);
        assert_eq!(sidebar::WIDTH, 232.0);
        assert_eq!(sidebar::PAD, sidebar::ITEM_PAD_X);
        assert_eq!(sidebar::GROUP_GAP, sidebar::ITEM_GAP * 2.0);
        assert_eq!(sidebar::ITEM_HEIGHT, HIT_TARGET);
    }
}
