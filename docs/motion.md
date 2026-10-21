# Motion

How Muse moves. Layout tokens live in [layout.md](./layout.md). This file is the animation contract.

**Base.** Stacked on the layout primitives branch (`cursor/layout-primitives-ebae`, PR #25), which itself sits on play-queue + waveform (PRs #23 / #24). Not yet `main`.

## gpuix cannot scale

Investigated again in `@gpuix/react` 0.7.0 (`dist/types/host.d.ts`):

| API | What it can do | What it cannot |
| --- | --- | --- |
| `StyleDesc` | flex, size, padding, inset, opacity, radius, `hover` / `active` | `transform`, `scale`, `translate`, `zIndex` |
| `MotionStyle` (`motion.div`) | `width`, `height`, `opacity`, `top` / `right` / `bottom` / `left`, `borderRadius` | `transform`, `scale`, `translate`, `filter` / blur |
| `MotionEase` | `linear` / `ease` / `easeIn` / `easeOut` / `easeInOut` / cubic tuples | springs |

There is no wrapper trick that adds a GPU transform. Animating `width` / `height` is the only size channel, and it is layout, not a layer scale.

## Press (Emil Kowalski)

Target: scale `0.97`, 100–160ms ease-out, down on pointer-down, up on mouse-up, never on disabled.

Emulation, applied through `Button` and `IconButton`:

1. Press state machine (`press.ts`) — `idle` ↔ `pressed`. Disabled stays `idle`. Leave cancels (gpuix has no window mouse-up capture).
2. Painted size shrinks by `PRESS_INSET` 1px per side via `motion.div` `width` / `height` (icon buttons, known box) or `height` only (text buttons, auto width). Outer hit target stays the token size so the row does not jump.
3. Opacity steps to `motion.activeOpacity` (0.76) on the same 140ms `cubic-bezier(0.23, 1, 0.32, 1)` ease-out.

That is about `38/40 = 0.95` on a 40px control — the closest even-pixel stand-in for 0.97. Under `MUSE_REDUCED_MOTION=1` the inset is skipped and only opacity remains.

## What animates, and what does not

Emil: if the user will see it 100+ times a day, do not animate. `apple-design` / `better-ui`: no motion on high-frequency chrome.

| Surface | Motion | Why |
| --- | --- | --- |
| Button / IconButton press | Inset + opacity, 140ms ease-out | Feedback that the UI heard the press |
| Hover wash | Instant `backgroundColor` | Tens of times a day; color only |
| Row hover / selection | Instant | High-frequency list |
| ⌘K palette | Instant | Raycast / Emil: never animate the palette |
| Action menu / sort panel | Opacity 0 → 1, 160ms ease-out | Occasional overlay. Cannot scale from 0.95 or set transform-origin |
| Toasts | Same fade in; stack is a `VStack` gap | Sonner-style scale stack needs transform. Exit is instant (no presence) |
| Now-playing expand | Fade in, 160ms | Occasional. Floats over the list (no layout reflow); size stays instant |
| Inspector / sidebar | Instant | Drag is 1:1 (`apple-design`). Show/hide is frequent chrome |
| Segmented tabs | Instant | High-frequency; no measured indicator slide without transform |
| Player pill | Instant | Always on screen; press on its buttons only |

Never animate from scale 0 (and we cannot scale anyway). Overlay enter is opacity only, starting from 0, not from a zero size.

## Reduced motion

gpuix does not expose `prefers-reduced-motion`, so `prefersReducedMotion()` reads macOS **Settings → Accessibility → Display → Reduce motion** (`defaults read com.apple.universalaccess reduceMotion`) once at launch; a change applies on relaunch. `MUSE_REDUCED_MOTION=1` (or `true`) forces it on anywhere. Then press is opacity-only, overlays skip the fade (`initial={false}`), and the visualizer stops following the live spectrum.

Nothing moves on its own: paused and silent visualizer bars hold still, and busy status is a progress bar plus Cancel, not a pulse (WCAG 2.2.2).

## Tests

`press.test.ts` — down / up / leave / disabled. `easing.test.ts` — clamp, endpoints, ease-out is ahead of linear, press duration in 100–160ms. `press-paint` cases cover inset, opacity, and overlay enter under reduced motion.
