# Design language

Muse paints with the Stamati design system. gpuix cannot consume CSS, so `scripts/sync-ds-tokens.ts` turns `design/ds-snapshot/tokens.json` into `apps/desktop/src/theme.generated.ts`. Where the design system’s colors, accent, or values differ from Muse’s old black / white / `#007BFF` theme, **the design system wins**.

Refresh the snapshot from a local `stamatim/design-system` clone (the GitHub App token for this repo cannot read that private repository):

```bash
bun run ds:refresh-snapshot -- /path/to/design-system
bun run ds:sync-tokens
```

`bun test` includes `tokens-sync.test.ts`, which regenerates the theme file and fails if it would change.

## Appearance

Muse is a dark desktop app. `theme.ts` reads `dsHex.dark`. Light tokens ship in `dsHex.light` for a later appearance switch; they are not wired to a control.

## Color tokens

Semantic names match `tokens.css`. Components reference roles, never a hex and never a hue name.

| Design system | Muse (`color.*`) | Role |
| --- | --- | --- |
| `--background` | `background` (`canvas`) | Page canvas |
| `--foreground` | `foreground` (`text`) | Body text |
| `--card` | `card` (`raised`) | Raised surface |
| `--card-foreground` | `cardForeground` | Text on card |
| `--popover` | `popover` | Overlay surface (menus, palette, toasts) |
| `--popover-foreground` | `popoverForeground` | Text on popover |
| `--primary` | `primary` | Filled action (default Button, play, seek fill, switch on) |
| `--primary-foreground` | `primaryForeground` (`onPrimary`) | Text/icon on primary |
| `--secondary` | `secondary` | Quiet fill (volume off, selected chrome) |
| `--secondary-foreground` | `secondaryForeground` | Text on secondary |
| `--muted` | `muted` | Muted band (tabs track, skeleton) |
| `--muted-foreground` | `mutedForeground` (`tertiary`) | Captions and secondary text |
| `--accent` | `accent` (`overlay`) | Hover wash — **not** a brand hue |
| `--accent-foreground` | `accentForeground` | Text on accent wash |
| `--destructive` | `destructive` | Destructive text / tint |
| `--border-subtle` | `borderSubtle` | Decorative edges |
| `--border` | `border` | Default structure (outline Button, Tag) |
| `--border-strong` | `borderStrong` | Hover/active on those edges |
| `--separator` | `separator` (`divider`) | Content divider |
| `--input` | `input` | Control edge (≥3:1) |
| `--ring` | `ring` | Focus ring |
| `--sidebar` | `sidebar` | Sidebar fill |
| `--sidebar-foreground` | `sidebarForeground` | Sidebar text |
| `--sidebar-primary` | `sidebarPrimary` | Chromatic sidebar indicator (dark `#1447e6`) |
| `--sidebar-accent` | `sidebarAccent` | Active sidebar row |
| `--sidebar-border` | `sidebarBorder` | Sidebar edge (aliases subtle) |
| `--sidebar-ring` | `sidebarRing` | Sidebar focus |
| `--tag-*` | `tag.*` | Tag/chip presets |
| `--chart-1`…`--chart-5` | `chart.1`…`chart.5` | Data series |
| `--invert` | `invert` | Inverted band |
| `--radius` | `radius.lg` = 10px | See radii |

gpuix has no alpha. Web `/20` and `color-mix` fills become solid mixes in `fill.*` (`primaryHover`, `destructive`, `input`, `selection`).

`visColor` stays in the hue-264 family: muted-foreground → foreground → primary. It no longer ramps to `#007BFF`.

### Text tones (`Txt`)

| `tone` | Token |
| --- | --- |
| `foreground` / `text` | `--foreground` |
| `muted` / `secondary` / `tertiary` | `--muted-foreground` |
| `primary` / `accent` | `--primary` (link / playing title) |
| `onPrimary` / `onAccent` | `--primary-foreground` |
| `destructive` | `--destructive` |
| `inverse` | `--invert-foreground` |

`tone="accent"` is kept as an alias. It is **not** the hover-wash surface.

## Radii

`--radius` is `0.625rem`. Muse assumes a 16px root.

| Token | px | Formula |
| --- | --- | --- |
| `radius.sm` | 6 | × 0.6 |
| `radius.md` | 8 | × 0.8 |
| `radius.lg` | 10 | `--radius` |
| `radius.xl` | 14 | × 1.4 |
| `radius.2xl` | 18 | × 1.8 |
| `radius.full` | 999 | pills |

## Spacing, type, measure

The design-system snapshot does not ship a space or type scale (Geist lives on the web). Muse keeps the 4px `space` / `GAP` scale in [layout.md](./layout.md) and the existing px type / `measure` hits. `measure.button` is 36 to match registry `h-9`; fields stay `measure.control` 40.

## Motion

| Design system | Muse |
| --- | --- |
| Button `duration-150 ease-out` | Press still uses the existing 140ms ease-out inset + opacity ([motion.md](./motion.md)) |
| `--sidebar-reveal-open-delay` 150ms / close 250ms | `motion.sidebarRevealOpen` / `sidebarRevealClose` |
| `disabled:opacity-50` | `motion.disabledOpacity` 0.5 |
| `active:scale-[0.96]` / `translate-y-px` | gpuix has no `transform`; press inset 1px stands in |
| Tooltip zoom / slide | Opacity-only overlay enter; tooltip is a static chip |

`MUSE_REDUCED_MOTION=1` still skips the inset and overlay fade.

## Components

| Design system | Muse | Notes |
| --- | --- | --- |
| `Button` default / secondary / outline / ghost / destructive / link; sizes xs–lg + icon | `Button`, `IconButton` | Press animation kept. `tone="accent"` on IconButton aliases `primary`. Focus uses `--ring`. |
| `Input` | `TextField` / `SearchField` | `--input` edge, `--ring` focus, `fill.input` wash. |
| `Badge` / `tags` | `Chip`, `QualityBadge` | Pill radius. Playback speed (other PR) should be a `Chip` size `sm`, ghost at 1×, secondary otherwise. |
| `Item` | `ListRow` | Track rows. Instant hover. Focus ring. `role="option"`. |
| `Card` / `Section` | `Panel`, `SectionCard` | `rounded-xl` + `--card` + `--border-subtle`. |
| `Separator` | `Divider` | `--separator`. |
| `Tooltip` | `Tooltip` | `--foreground` fill / `--background` text. No portal, arrow, or zoom. Seek times use this. |
| `Tabs` | `Segmented` | Muted track, 3px pad, active `fill.input`. Instant; no indicator slide. |
| `Switch` | `Toggle` | On = `--primary`, off = `--input`. |
| `Dialog` / `Sheet` | In-inspector `SectionCard` confirms | gpuix has no modal portal or backdrop blur. Palette is `role="dialog"` on `--popover`. |
| `DropdownMenu` | `ActionMenu`, `SortMenu` | Popover surface, fade in, no scale-from-origin. |
| `Slider` / scrubber | `SeekBar`, volume segments | Fill `--primary`, track `--secondary`, playhead `--foreground`. |
| `Toast` | `Toaster` | Popover card; error uses `--destructive` border. |
| `Skeleton` | `Skeleton` | `--muted`. |
| `Container` / `Stack` / `Inline` | `Container`, `Stack` / `HStack` / `VStack` | Muse layout tokens, not web spacing utilities. |
| Sidebar | `SidebarRow` | `--sidebar*` roles. Active icon `--sidebar-primary`. |

## AccessKit

Primitives spread `role` / `aria-label` from `a11y.ts` (button, slider, switch, tablist/tab, menu/menuitem, listbox/option, dialog, status, separator, tooltip, progressbar, searchbox/textbox). gpuix 0.7 host types may ignore unknown attributes; keep `testId`, `tabIndex`, and the visible `--ring` focus hairline. Do not drop those when restyling.

## Gaps (gpuix cannot match the web registry)

| Web | Why Muse cannot |
| --- | --- |
| CSS variables, `oklch()`, `color-mix`, `/20` alpha | No CSS. Hex + `mixRgb` / `fill.*`. |
| Geist Sans / Mono | No webfont loader. Helvetica / Menlo (IBM Plex in some hosts). |
| `focus-visible:ring-3` offset rings | 1px `--ring` border. No box-shadow, no outline-offset. |
| `transform`, scale, slide, tooltip arrow | Press inset + opacity. Overlay fade only. |
| `font-variant-numeric: tabular-nums` | Mono face on times and counts. |
| Portal / `z-index` stacking | Absolute children. Dialogs stay in-place cards. |
| `shadow-xs`, backdrop-blur | Hairline `--border` / `--border-subtle`. |
| Light/dark class toggle | Dark only. |
| Forced-colors / `outline` | Not exposed. |

## What changed from the old Muse theme

- Canvas `#0A0A0A` → `--background` `#0b0d13` (cool hue 264, not pure gray).
- Brand fill `#007BFF` → `--primary` `#dbdee5` (play, seek played portion, default button).
- Focus `#007BFF` → `--ring` `#70737b`.
- Alpha overlays `#FFFFFF14` → solid `--accent` / `--secondary`.
- Radius 4 / 8 / 12 → 6 / 8 / 10.
- Disabled opacity 0.38 → 0.5.
