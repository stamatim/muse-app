# Layout primitives

Muse lays out with a small set of shared components. Spacing comes from the 4px `space` scale in `theme.ts`. Do not invent ad-hoc gaps or paddings when a token exists.

**Base.** Color, radius, and component chrome live in [design-language.md](./design-language.md). This file is the layout contract.

## Tokens

| Gap | px | `space` |
| --- | --- | --- |
| `none` | 0 | `0` |
| `xs` | 4 | `1` |
| `sm` | 8 | `2` |
| `md` | 12 | `3` |
| `lg` | 16 | `4` |
| `xl` | 20 | `5` |
| `2xl` | 24 | `6` |

Inside a group use one step. Between groups use `groupGap` (2×), per `better-layout`.

## Components

### `Container`

Page padding and max width per screen type.

| Kind | When | Padding | Gap | Titlebar |
| --- | --- | --- | --- | --- |
| `page` | Setup, Settings | 32 / 24–32 | `xl` | yes |
| `pane` | Room header (Inbox, Collection, DJ, Cold) | 20 / 12 | `md` | yes |
| `section` | Raised cards | 20 | `lg` | no |
| `compact` | Inspector, compact cards | 12 | `sm` | no |
| `chrome` | Player pill, status, selection bar | 16 / 8 | `md` | no |

`titlebar` adds `TITLEBAR_CLEARANCE` to `paddingTop` (86 on macOS, 20 elsewhere).

### `Stack` / `VStack` / `HStack`

Flex column or row. Props: `gap`, `align` (`start` / `center` / `end` / `stretch`), `justify` (`start` / `center` / `end` / `between` / `around`), `wrap`, `grow`, `divider`.

Rows default `align="center"`. Columns default `align="stretch"`.

### `Spacer`

`flexGrow: 1` filler. Put identifying content first and actions after a `Spacer` (`better-layout` reading order).

### `EDGE_INSET` (main column spine)

Pane header, track table (rows and column header), player toolbar and status bar all start content `EDGE_INSET` (20) from the pane edge. The table, toolbar and status bar run edge to edge and draw single divider lines, not boxes. Track rows keep a transparent 1px border (the accent focus ring) and paint their divider as a non-hit 1px line, so focus never shifts content.

Resize handles float over the inside edge of the pane they resize (`ResizeHandle edge`), so they take no width and leave no gap between panes.

## Rules

1. Drive `gap` / padding from these primitives. Raw `space[n]` is fine for a one-off optical nudge (icon inset, 1px title stack).
2. Keep chrome measures (`measure.row` 48, `measure.player` 64, `measure.control` 40) as fixed hits. `IconButton` `xs`/`sm` visuals stay 24/32; the positioned hitbox is 40. Primitives do not replace those.
3. Do not add `transform`. gpuix `StyleDesc` has none. Press and overlay motion live in [motion.md](./motion.md).
4. High-frequency list rows stay instant. Spacing changes here are layout, not motion.

## Tests

`layout.test.ts` covers gap resolution, stack direction/align/justify, and container padding including titlebar clearance.
