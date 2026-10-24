# ElevenLabs UI adoption

Ports of [ElevenLabs UI](https://ui.elevenlabs.io/docs) structure, proportions, and state — not the React/DOM source — into Muse’s gpuix desktop app.

**Base.** PRs #17, #19, and #20 are on `main`. This work branches from current `main`.

**Constraint.** ElevenLabs UI is shadcn + Radix + CSS + canvas + (for Orb) Three.js. Muse is gpuix React on gpui: no DOM, no CSS, no `transform` / `zIndex` / `font-variant-numeric`. Skills in `.agents/skills/` win when they conflict — especially `apple-design` (restraint, 1:1 drag), `better-ui` (no motion on high-frequency UI), and `build-gpui-apps` (tokens, visible state, no invented APIs).

Sources read: `apps/www/registry/elevenlabs-ui/ui/` on [elevenlabs/ui](https://github.com/elevenlabs/ui) (`audio-player`, `scrub-bar`, `waveform`, `live-waveform`, `bar-visualizer`, `orb`, `matrix`, `shimmering-text`, `voice-button`, `speech-input`, `transcript-viewer`, `conversation-bar`, `mic-selector`, `voice-picker`, plus primitives `button`, `card`, `tabs`, `badge`, `tooltip`, `command`, `sidebar`, `resizable`, `skeleton`, `sonner`, `progress`, `slider`, `switch`, `scroll-area`, `separator`).

## Adopted

| Muse | ElevenLabs source | What was ported |
| --- | --- | --- |
| `command-palette.ts` + overlay | `command.tsx` | Cmd+K catalog: filter, groups, arrow/Enter/Escape. Jump to room, rebuild/identify/cancel, play, inspector, now playing, selected-track actions. |
| `BarVisualizer` | `bar-visualizer.tsx` | Idle / paused / wave / loading. Wave is the live `visualizer.spectrum` tap, downsampled to 12 bars. Loading is the outside-in pair bounce. Paused and silent bars hold still (no idle breath: WCAG 2.2.2). Reduce motion freezes the bars. Accent only at high energy (`visColor`). |
| Player pill composition | `audio-player.tsx` + `scrub-bar.tsx` | Left now-playing, center shuffle/prev/play/next/repeat + wide seek (elapsed / remaining), right volume / speed / queue / inspector. No mini spectrum in the bar. |
| Expanded now-playing card | Audio-player “large” composition | Large cover, title/artist, bigger visualizer, Reveal in Finder, and (FR-705) a Now playing / Next up queue. |
| `action-state.ts` on Ingest Download | `voice-button.tsx` | `idle → processing → success \| error`, 1.5s feedback hold, labels Download / Downloading / Downloaded / Failed. No live mic waveform (gpuix has no canvas analyser). |
| ~~`ShimmerText`~~ | `shimmering-text.tsx` | Removed. The opacity pulse ran for whole jobs with no way to stop it and ignored Reduce motion; the progress bar and Cancel already say busy. |
| `Skeleton` on covers | `skeleton.tsx` | Placeholder while `CoverStore.peek` is still `undefined`. Missing art stays the disc glyph. |
| `ProgressBar` in the status bar | `progress.tsx` | Determinate `done/total` fill when Rebuild/Identify report progress. |
| `ResizeHandle` + persisted widths | `resizable.tsx` | Sidebar 180–360px, inspector 260–480px. Written to `AppSettings` on mouse-up, not per pixel. |
| `Segmented` on Settings | `tabs.tsx` | Folders / Metadata, h-32 pill, raised active chip. |
| Existing `SectionCard`, `QualityBadge`, `Button`, `Toaster`, `SeekBar` | `card`, `badge`, `button`, `sonner`, `slider` / `scrub-bar` | Already matching; left in place. |

Behavior and data handling are unchanged: identify, ingest, relocate, trash, and playback APIs are the same. Palette commands call the same `act` / `performAction` paths as the buttons.

## Styling pass (ElevenLabs UI source + Mobbin ElevenLabs web screens)

The ui.elevenlabs.io site refuses automated fetches, so specs came from the `elevenlabs/ui` registry source on GitHub. Layout cues came from ElevenLabs web screens on Mobbin (voice library, Voice Isolator history, Studio player). Muse stays dark and monochrome with `#007BFF`; only sizes, weights and column treatment were taken.

| Muse | Source | Change |
| --- | --- | --- |
| `measure.control` | `button` / `input` `h-9` | 40 → 36 for buttons and fields |
| `Button` text | `button` `font-medium` | semibold → medium |
| `SidebarRow` | ElevenLabs nav | 36 → 32 rows |
| Track table head | `table` head `font-medium`; Mobbin history tables | Muted medium caption labels; Time right-aligned over its numbers |
| Track rows | Mobbin history "Format" column | Quality is plain muted text, not a filled pill; subtitle 11 → 12 |
| `QualityBadge` (inspector) | `badge` `outline` | Hairline border, no fill, 12px medium |
| Seek times | `audio-player` time `text-sm tabular-nums` | 11 → 12, mono, secondary |

## Skipped (and why)

| Component | Reason |
| --- | --- |
| `orb.tsx` | Three.js / WebGL. gpuix cannot host it. The bar visualizer covers “now playing is alive.” |
| `matrix.tsx` | LED-grid / VU toy. Too loud for a calm library. |
| `waveform.tsx`, `live-waveform.tsx` | Canvas + microphone. The seek bar stays a solid bar; decoded file peaks now paint inside it (native extractor). Live spectrum still feeds the bar visualizer. |
| `conversation-bar`, `conversation`, `speech-input`, `transcript-viewer`, `mic-selector`, `voice-picker` | Voice-chat / transcription products. Muse is a music library. |
| Play-button buffering spinner | Local files decode in `load()`; `JsPlayerSnapshot` has no buffering flag. |
| Queue in now-playing | Landed in the play-queue pass (FR-705). |
| `tooltip.tsx` as a system | Seek already has a hover time chip. A portal tooltip on every icon would fight `better-ui` (high-frequency motion/chrome). |
| `sidebar.tsx` primitive | Muse already has a room list. We resized it rather than restyling it as a shadcn sidebar. |
| `scroll-area`, `separator`, `switch` | Already covered by overflow lists, hairline dividers, and `Toggle`. |
| CSS shimmer / canvas analyser in the Download button | gpuix cannot do either. The state machine is the useful part. |

## Follow-ups

- Pitch-preserving time-stretch, if the native engine grows it (speed already exists; pitch still follows rate).
- A real queue (up next) inside the expanded now-playing card — landed (FR-705).
- Indeterminate progress when a job has no `total` yet.
- Hover names on icon-only controls, if gpuix gets a cheap tooltip primitive.
- Command-palette fuzzy ranking (token AND-match is enough for this catalog).

## Verification

**Tests (this PR).** Palette filtering / grouping / index wrap; action-state transitions and 1.5s hold; pane clamp + inverted inspector drag; visualizer mode + loading sequence + static paused / silent bars; `progressRatio`; Cmd+K in `interpretKey`; existing job-status / theme / layout contracts.

**Not a real gpuix window.** `bun test` and `cargo test --workspace` do not open the macOS app. The native test renderer in `layout-contract.test.tsx` only mounts if `@gpuix/react/testing` is present; it does not exercise the palette overlay, resize drag, or live spectrum.

**macOS hand-check**

1. ⌘K opens the palette; type `inbox` and Enter jumps to Inbox; Escape closes.
2. Arrow to Identify / Rebuild (when those commands are enabled) and Enter runs the same job as the toolbar.
3. Drag the sidebar and inspector edges; quit and relaunch — widths persist. Extreme drags clamp.
4. Play a track: the center seek fills and remaining counts down; the expanded card’s 12-bar visualizer moves with the music; paused and empty bars hold still.
5. Click the player cover or Show queue: now-playing card with large cover + visualizer; Reveal in Finder works; Escape closes it after the palette. Inspector toggle on the right opens the metadata pane.
6. Paste a valid URL and Download: label goes Downloading → Downloaded, then back to Download. A failed URL shows Failed, then resets. Cancel mid-download returns to Download.
7. Rebuild / Identify: status text holds still; a thin accent bar tracks `done/total`; Cancel still works.
8. Scroll a room before covers resolve: thumbs are quiet blocks, then art or the disc glyph. No flash of the wrong file.
9. Settings → Folders / Metadata tabs switch the card, they do not change vault data until Save / Add field.
10. Tokens follow the Stamati design system (see [design-language.md](./design-language.md)). No leftover ElevenLabs primary, no `#007BFF`.
