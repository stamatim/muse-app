# Muse UI / UX audit

Whole-app review against the skills on `main` (`431706f`) and the product direction: dark, monochrome, `#007BFF` only as accent; Apple Music / ElevenLabs / [untitled] for structure, not brand colors.

**Base.** PR #16 and PR #17 are merged. This work branches from current `main`.

**Stack.** gpuix React on gpui. No DOM, no CSS. gpuix 0.8 exposes AccessKit through `role` and `aria-*` (`aria-label`, `aria-description`, `aria-expanded`, `aria-selected`, `aria-valuetext`, `aria-level`). `StyleDesc` supports `hover` / `active`, `tabIndex`, `onFocus` / `onBlur`, `onMouseDownOutside`, and `onAuxClick`. It does not support `transform`, `font-variant-numeric`, or `:focus-visible`. Focus rings are a hairline `--ring` border (`color.ring`).

**Convention docs found.** `docs/requirements/*`, ADRs, `theme.ts` tokens. No CONTRIBUTING / Storybook.

## Skills read

Read every `SKILL.md` under `.agents/skills/` (none under `.cursor/skills/`):

| Skill | How it was used |
| --- | --- |
| `better-interface` | Orchestration, severity, escalation triggers, cheaper-fix order |
| `better-accessibility` | Keyboard, focus, hit targets, names, errors that recover, reduced motion |
| `better-layout` | Grouping, alignment spines, truncation with a way back, one primary action |
| `better-writing` | Empty / error / confirm copy, verb-first buttons, ellipsis |
| `better-typography` | Scale, tabular nums, truncation, punctuation |
| `better-colors` | Token roles, one accent, contrast pairs, color-not-alone |
| `better-ui` | Surfaces, icons, press feedback, no motion on high-frequency UI |
| `build-gpui-apps` + Design / Coding / Focus / A11y / KeyBinding guides | Desktop conventions, default arrow cursor, visible state, ellipsis, tokens |
| `apple-design` | Direct manipulation, feedback on press, spatial consistency, restraint |
| `emil-design-eng` | When not to animate, press feedback, origin-aware overlays |
| `ask-sonner` | Toast rules (Muse has no toaster — status bar is the stand-in) |
| `break-ui` / `break` | Worst-case titles, missing covers, empty / one / long lists |
| `explain-interface`, `build-design`, `interface-review` | Method only; this is a whole-app audit, not a change review or Figma build |
| `animate`, `improve-animations`, `find-animation-opportunities`, `review-animations`, `animation-performance`, `animation-vocabulary`, `transitions-dev`, `transitions-polish` | Restraint: do not add motion to list, keyboard, or hover |
| `state-machine`, `variant`, `prototype`, `pick-ui-library` | Not invoked (user asked to implement, not to prototype) |
| `mobile-native`, `animate-expo`, `write-swift` | Not applicable |

## Skill conflicts (skill wins)

| Earlier instruction | Skill | What we did |
| --- | --- | --- |
| Pointer-hand cursor on controls | Design Guides: default arrow; hand only for links | Keep `cursor: "default"` |
| Circular playhead / waveform seek | Owner video + later PRs; Kit Slider if it fits | Solid bar already on main; Kit Slider not added (existing gpuix React app) |
| Press scale `0.96` (`better-ui`) | gpuix has no `transform` | Keep opacity press (`motion.activeOpacity`) |
| `font-variant-numeric: tabular-nums` | gpuix has no OpenType feature API | Mono face on times and counts |
| Native `<button>` / ARIA | gpuix 0.8 AccessKit roles | `role` + `aria-label` / selected / expanded / valuetext on chrome; `testId` stays for tests |
| Kit `DropdownMenu` / rem helpers | Scoped fix in an existing gpuix app; Muse already owns `space` / `measure` | Do not add `gpui_kit`; do not migrate px tokens to rem in this PR |
| `apple-design` / `emil-design-eng` “only say I’m ready” | User asked to audit and implement | Follow the user task and `better-interface` |
| Undo instead of confirm (`apple-design` Agency, `better-writing`) | FR-309 / ADR-0011: confirm before Trash | Confirm Trash (required), then Undo toast to restore |
| Auto-dismiss every toast (user request) | `better-accessibility`: action/error toasts stay | Success/info auto-dismiss; error and Undo stay |
| rem / Dynamic Type (`apple-design`, GPUI Kit) | User: leave rem zoom deferred; `better-ui` keep project tokens | Stay on px `space` / `measure` |
| Press scale `0.96` / springs | gpuix has no `transform`; better-ui: no motion on frequent chrome | Opacity press; toasts are instant (no spring) |

## Verification

There is no live Muse window on this machine. Linux has no `TestGpuixRenderer`. Findings below are from source and unit tests. **Not verified:** visible focus rings, hover wash, truncation at real widths, contrast on the painted surface, VoiceOver, reduced-motion, window resize, and drag-and-drop of files.

---

## Prioritized findings

Effort: **S** hours-or-less, **M** a contained module, **L** a product or architecture change. Status is filled in as this PR lands.

### P0 — interaction correctness and keyboard / selection

| # | What | Where | Why | Effort | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Single-select only; no shift-range or cmd/ctrl-toggle | `library-app.tsx` `selectedPath`, `TrackRow` click | Library UIs expect multi-select even before bulk actions exist | M | Fixed — visual + inspector follows anchor; bulk actions deferred |
| 2 | No Up/Down/Home/End list navigation | `library-app.tsx` `onKeyDown` | Keyboard users cannot move through the list | M | Fixed |
| 3 | Enter does not play | `TrackRow` double-click only | Standard “select, Enter” path missing | S | Fixed |
| 4 | Space / arrows fire while typing | Root `onKeyDown` | Space in search or tags can toggle playback | S | Fixed — ignore when a field is focused |
| 5 | Skip step disagrees: root ±5s, player buttons ±10s labeled “10 seconds” | `library-app.tsx`, `player-bar.tsx`, `seek-bar.tsx` | Learned shortcuts lie | S | Fixed — 10s everywhere |
| 6 | Seek bar is focusable with no visible ring | `seek-bar.tsx` | Keyboard users cannot see the active control | S | Fixed |
| 7 | Sort menu is mouse-only; no outside click | `sort-menu.tsx` | Keyboard cannot open it; panel can stick | S | Fixed |
| 8 | Selection survives room / search filter | `setView`, `query` | Inspector can show a track that is not in the list | S | Fixed — prune to visible paths |
| 9 | Virtual list does not reveal the keyboard selection | `virtual-list` `listStart` | Arrowing off-window loses the row | S | Fixed — keep anchor in the window |
| 10 | Skip buttons look live with nothing loaded | `player-bar.tsx` | Misleading affordance | S | Fixed |

### P1 — empty, loading, error, copy

| # | What | Where | Why | Effort | Status |
| --- | --- | --- | --- | --- | --- |
| 11 | Every room uses “Drop files into inbox, or ingest a URL.” | `EmptyState` in `library-app.tsx` | Wrong next step in Collection / DJ / Cold | S | Fixed |
| 12 | Search-no-results looks like an empty room | Same | Users think the library is gone | S | Fixed |
| 13 | Errors live only in a 28px status bar with no dismiss or recovery | Status strip, `act()` | Escalation trigger: error with no way to recover | S | Fixed — recover line + dismiss |
| 14 | Setup vault-open failure stays in the footer | `SetupPane` vs `error` | First-run miss | S | Fixed — error on the pane |
| 15 | Inbox refresh failures are swallowed | `refreshInbox().catch(() => undefined)` | Silent drift | S | Fixed — one status note |
| 16 | Remove schema field is one click, no confirm | `SettingsPane` | Destructive without confirm or undo | S | Fixed |
| 17 | Inbox helper text shows on every room | Header caption | Noise; mentions ingest off Inbox | S | Fixed |
| 18 | Folder picker returning `null` has no copy | `folder-picker.ts`, Setup / Settings Browse | Browse appears dead on Linux without zenity | S | Fixed |
| 19 | Player idle copy mixes instruction and metadata | `player-bar.tsx` | “Select a track, then play” vs “Unknown artist” | S | Fixed |
| 20 | Column “Format” shows bits + rate | Header vs `formatQualityBadge` | Label lies | S | Fixed — “Quality” |
| 21 | Identity hash looks like debug output | Inspector footer | No label | S | Fixed |
| 22 | Inspector empty is a shrug | “Select a track.” | Empty states should point forward | S | Fixed |
| 23 | No unsaved-tags cue | Inspector Save | Selecting another row silently drops edits | S | Fixed — “Unsaved” cue only (no blocking) |
| 24 | Settings empty fields have no next step | “No custom fields yet.” | Weak empty | S | Fixed |

### P2 — hover, focus, hit targets, feedback

| # | What | Where | Why | Effort | Status |
| --- | --- | --- | --- | --- | --- |
| 25 | No visible focus on buttons, icon buttons, sidebar, rows, sort | Shared controls | Escalation: keyboard-reachable with no indicator | M | Fixed — accent border while focused |
| 26 | Search field is placeholder-only | `SearchField` | Placeholder is not a label | S | Fixed — visible “Search” label |
| 27 | Volume segments are ~4–8px tall and mouse-only | `VolumeScrub` | Weak hit; no keyboard | S | Fixed — full 32px track + arrows when focused |
| 28 | Toggle has no keyboard activation | `toggle.tsx` | Pointer-only switch | S | Fixed |
| 29 | Cover art has no alt distinction | `cover-art.tsx` | Decorative vs informative | S | Fixed — decorative (no label); title sits beside it |
| 30 | Status bar too short once it holds a control | `measure.status` 28 | Hit target | S | Fixed — 36 |

### P3 — typography, spacing, alignment

| # | What | Where | Why | Effort | Status |
| --- | --- | --- | --- | --- | --- |
| 31 | Times and counts use proportional figures | Rows, seek bar, sidebar | Columns jitter | S | Fixed — mono face (gpuix has no tabular-nums) |
| 32 | Duration column 48px / seek times 40px clip `H:MM:SS` | `measure.durationCol`, `seek-bar.tsx` | Long files overflow | S | Fixed — 56 / 52 |
| 33 | Inspector shortcut is undiscoverable | Cmd/Ctrl+I | Hidden power feature | S | Fixed — label includes shortcut |
| 34 | Unplayable tracks have no list cue | `TrackRow` | User cannot see why Play no-ops | S | Fixed |
| 35 | Rebuild has no ellipsis (immediate) | Header | Correct — no dialog. Left as-is | — | OK |
| 36 | Settings Save paths not tied to `busy` | `SettingsPane` | Double submit while vault reopens | S | Fixed |

---

## Follow-up status (after the deferred-actions pass)

| Item | Status | Notes |
| --- | --- | --- |
| Bulk actions on multi-select | **Done** | Selection bar (2+) + row `…` / right-click. Process, Identify, DJ, cold storage, Trash… Undo after cold / DJ / trash. |
| Context menu / row `…` | **Done** | `onAuxClick` + `ActionMenu`. Play, Reveal, Copy path, Identify, Process, DJ, Cold, Trash… |
| Dirty-tag confirm | **Done** | Save tags / Discard / Keep editing before leaving a dirty track. |
| Cover file Browse | **Done** | Native image picker + path field + drop onto cover (uses picker as the single-pointer path). |
| Toasts | **Done** | Stacked bottom-right. Success/info auto-dismiss (hover-pause). Error and Undo stay until dismissed. Escape dismisses the top toast. Status strip announces the newest toast. |
| Inbox URL validation | **Done** | Download stays disabled until `http(s)://…`. |
| Job cancel | **Done** | AbortSignal through Identify, Rebuild, and Download (kills yt-dlp). Cancel in the status strip. Aborted jobs toast `Identify cancelled · n/m` and do not swap a failed rebuild. |
| Near-miss review UI | **Done** | Persist pending pairs in `.muse/near-misses.yaml`. Inbox card: candidate pair, similarity, reason. Same work (keeper rules), Keep both, Dismiss. Reviewed pairs do not re-flag. |
| AccessKit / real roles | **Done** | Desktop on `@gpuix/react` / `@gpuix/native` 0.8.0. Play/pause, next/prev, scrubber, volume, track rows, queue, inspector, settings, tabs, menus, palette, and status expose roles, names, and values. Focused chrome keeps Space/arrows. A `role="status"` node announces now-playing. |
| Virtualize + rem zoom | **Deferred** | apple-design / GPUI Kit prefer rem. better-ui says keep project tokens. User asked to leave rem zoom deferred; px `space` / `measure` stay. |
| Layout primitives | **Done** | `Container` / `Stack` / `Spacer` drive page, pane, section, compact, and chrome padding. Gap tokens `xs`–`2xl` map to the 4px `space` scale. See `docs/layout.md`. |
| Play queue | **Done** | Pure `play-queue.ts` model. Play Next / Add to Queue in row `…`, right-click, bulk bar, and ⌘K. Previous/Next follow list order (sort/search). Shuffle + repeat (off/all/one) on the player. Queue lives in the expanded now-playing card: Now playing + Next up, move up/down, remove, Clear. Auto-advance on natural end (engine has no preload, so the next file loads immediately). Persist in `settings.json`. Missing/unplayable paths are pruned and skipped. |
| Full-file waveform | **Done** | Engine extracts 256 peak buckets in the background, caches them under `~/Library/Caches/Muse/peaks` (path + mtime + size). The solid-bar scrubber stays: peaks paint inside the 10px track, played portion `#007BFF`, 2px playhead. Fallback is the current fill while loading or if decode fails. Expanded now-playing shows a taller read-only waveform. Row thumbnails deferred (virtual-list cost). |
| Adopt GPUI Kit | **Deferred** | Skill: ask first. User left this deferred. |
| Motion on inspector / sort | **OK** | better-ui: no animation on frequent chrome. Instant is correct. |
| Press + overlay motion | **Done** | Emil press emulated (1px inset + opacity, 140ms ease-out) on `Button` / `IconButton`. Menus, sort panel, toasts, and now-playing fade in. Palette, rows, tabs, sidebar stay instant. See `docs/motion.md`. gpuix still has no `transform`. |
| Click + scroll after #32 | **Done** | GPUI does not bubble. Press-inset paint stole hits; idle `"transparent"` rows had no hitbox; Settings/inspector used unbounded or two-axis overflow. See [design-language.md](./design-language.md). |

## Controls pass (verified in the gpuix test renderer)

This pass drove the real `MuseApp` in `@gpuix/react/testing` against a throwaway vault (`MUSE_SETTINGS_PATH` points settings at it) and clicked or keyed every control. Findings marked **dead** did nothing on `main`.

| # | What | Where | Fix |
| --- | --- | --- | --- |
| 37 | **Dead:** filled buttons (default / outline), accent + active icon buttons (Play pill, Shuffle/Repeat when on), row cover art | `Button`, `IconButton` press layer, `CoverArt`, `QualityBadge`, `Toggle` | gpuix blocks hits behind any element that paints a fill or is positioned — including its own clickable parent. Decorative layers now set `pointerEvents: "none"`. Hover moved to the outer hit box. `controls-hit.test.tsx` clicks every control. |
| 38 | **Dead:** click-to-seek | `SeekBar` fill, waveform and playhead layers (positioned) | Same fix; `pointerEvents` does not inherit, so each layer opts out |
| 39 | Undo on an older toast undid the newest move | `undoRelocate` / `undoRestore` single refs | Undo payload keyed per toast; Undo dismisses its toast |
| 40 | Trash… from menu / selection bar / ⌘K showed nothing when the inspector was closed or the anchor was not the first path | `performAction("trash")` | Confirm anchors on the selection anchor and opens the inspector |
| 41 | Enter on a menu item, toast Undo, or queue row also played the selected track; arrows in a menu moved the list and closed the menu | Key events bubble; no `stopPropagation` | Menus own keys while open; focusables use `useChromeFocus` (also releases on unmount) |
| 42 | Row menu was keyboard-dead; Sort menu could open but not pick; Settings tabs not focusable | `ActionMenu`, `SortMenu`, `Segmented` | Arrow / Home / End / Enter; Space stays play/pause |
| 43 | Double-click on a cover played then paused | `TrackRow` | Cover click plays once |
| 44 | Row `…` menu opened at a fixed spot; right-click near edges ran off-window | `menu` overlay | `<anchored>` at the pointer, flips to fit |
| 45 | Time / Quality headers 32px right of their columns | Column header row | Trailing slot matches the row `…` slot |
| 46 | Idle player said “Nothing playing” twice; Play disabled with a playable track selected | `PlayerBar` | One line; Play starts the selection or the restored queue |
| 47 | Toasts read “Moved to cold storage 1 track”, “Nothing to identified” | `summarizeBulk` | “1 track moved to cold storage”, “Nothing to change” |
| 48 | Return in Ingest URL / Vault / field key did nothing; Add field enabled with no key | Fields | `onSubmit` runs the form action; Add field disabled until a key |
| 49 | ⌘K arrowing past the fold lost the highlight; hints at 2.8:1 | `CommandPalette` | Scroll active row into view; hints tertiary |
| 50 | Volume ignored drag; splitters showed an arrow cursor | `VolumeScrub`, `ResizeHandle` | Drag tracks; `col-resize` cursor |

**Still open.** `layout-contract.test.tsx` measures the open Sort trigger at 30px, not 32 (also on `main`). The freedesktop trash tests fail on macOS (also on `main`).

## Consistency / accessibility pass

Review findings verified on `main` (`e91071e`) and fixed in this PR. Colors stay on the design-system tokens already mapped above; `fill.selection`, `fill.raised`, and `fill.raisedHover` exist because `--secondary` / `--muted` / `--accent` share a hex.

| # | What | Where | Fix |
| --- | --- | --- | --- |
| 63 | Focused `ListRow` painted `--secondary` over `fill.selection` | `list-row.tsx` | Selected wash wins. Focus is a `--ring`, not the hover fill. |
| 64 | IconButton `active` used `--secondary`, same hex as hover `--accent` | `icon-button.tsx` | On-state is `fill.selection` + `--primary` icon. |
| 65 | Speed chip hover equaled its secondary fill; menu hover equaled `fill.raised` (`--accent` is ~1 step away) | `player-bar.tsx` SpeedChip, `menu.tsx` | Speed uses `fill.secondaryHover` on the filled hit node. Menus use `fill.raisedHover`. |
| 66 | Hardcoded 2/3/10/14/18/24/240/320/420 sizes | ui primitives, seek, queue, palette | Named `measure` / `space` / `GAP` tokens. |
| 67 | IconButton `sm`/`xs` 32/24, Toggle ~18, menu rows 32 | those files | Positioned 40px hit (`expandHit`); visual chrome may stay smaller. Menu rows and Toggle rows are 40. |
| 68 | `EDGE_INSET` unused; column header and status bar drew boxes | `library-app.tsx` | Content starts at `EDGE_INSET`. Edge-to-edge `Divider`s, not boxes. |
| 69 | Switch used `aria-selected`; toggle buttons used `aria-selected` | `toggle.tsx`, `icon-button.tsx` | `aria-checked` / `aria-pressed`. |
| 70 | Menus had no Arrow / Home / End and did not focus on open; `menu-nav.ts` unused | `menu.tsx`, `sort-menu.tsx`, `library-app.tsx` | Wired `interpretMenuKey`. Auto-focus first item. App arrows while a menu is open go to the menu; Space still play/pauses. |

## Cross-discipline review pass (better-interface)

| # | What | Where | Fix |
| --- | --- | --- | --- |
| 51 | `tertiary` failed 4.5:1 everywhere (4.18:1 canvas, 2.90:1 focused row) | `theme.ts` | Superseded by the design-system `mutedForeground` (7.9:1 canvas, 6.1:1 hovered row, 6.8:1 selected row); `theme.test.ts` computes every pair |
| 52 | Shuffle / Repeat on and the playing row read by hue alone | `IconButton` `active`, `TrackRow` | Main's `active` tone (filled, foreground glyph, `aria-selected`); speaker icon on the playing row |
| 53 | Shimmer, paused "breath" and silent pulse ran forever and ignored Reduce motion | `ShimmerText` (removed), `bar-visualizer.ts` | Static bars; `prefersReducedMotion` reads the macOS setting |
| 54 | Splitters were pointer-drag only | `ResizeHandle` | Focusable; ← / → step 16px |
| 55 | Seek track collapsed to 0px at a 1024px window; chevron clipped at 900 | `PlayerBar`, `SeekBar`, `app.tsx` | Compact toolbar, 120px track floor, sidebar clamp, window `minWidth` / `minHeight` |
| 56 | Selection bar clipped Clear at 1280×800 | `SelectionBar` | Queue + Trash + Clear, rest in "More actions" (the row menu) |
| 57 | Expanded now-playing pushed the list out (521px with 8 queued) | `PlayerBar`, `QueuePanel` | Card floats over the list, capped to the window, one scroller, "Next up · n" |
| 58 | Partial bulk failures toasted as success and named nothing | `runOnPaths`, `performTrash` | Error toast with the first failing track and its recovery |
| 59 | Toasts truncated the recovery line | `Toaster`, `act` | Toasts wrap; job errors also toast |
| 60 | One Trash action, four names; selection bar labels drifted | Inspector, `SelectionBar` | "Move to Trash…" everywhere; confirm titles name the file |
| 61 | Two filled actions on Inbox; field and switch edges 1.5:1; 11px labels and status | `library-app.tsx`, `field.tsx`, `toggle.tsx` | Download outline; design-system `input` edge (3.3:1 on card, 3.5:1 on canvas); caption size |
| 62 | Every click drew a square accent box (focus ring on the square hit area, no `:focus-visible`) | `chrome-focus.ts`, `focus-style.ts`, all focusable controls, `TrackRow` | Rings paint only after keyboard navigation (root reports pointer vs nav keys); ring radius follows the painted shape. Text fields keep their focus border |

**Still host work.** gpuix exposes no accessibility tree, so VoiceOver reads nothing. The `label` / `testId` props are ready to feed AccessKit names once gpuix publishes nodes.

---

## What the owner should check by hand on macOS

### From the first polish pass
1. Shift-click and ⌘-click in a long Inbox list; inspector follows the last anchor; arrows extend with Shift.
2. Enter plays the focused playable track; Space pauses; neither fires while the search or a tag field is focused.
3. ← / → skip 10 seconds from the window and from the seek bar; Home / End on the list vs the seek bar.
4. Sort menu: click outside, Escape, and keyboard open (Tab to Sort, Space / Enter).
5. Empty Inbox vs empty Collection vs “No matches for ‘query’” with Clear search.
6. Fail Open vault with a bad path — error on the Setup card, dismissible status.
7. Remove a custom field — confirm, not one-click.
8. Focus rings on sidebar, Sort, buttons, seek bar, volume (Tab).
9. Long title, missing cover, unplayable row, hour-long duration.
10. Resize with sidebar + inspector + floating player; scrubber still tracks.

### From the deferred-actions pass
11. Select two or more tracks — selection bar: Identify, Process / DJ / Cold, Trash…, Clear.
12. Right-click and `…` on a row — Play, Reveal in Finder, Copy path, room actions, Trash…
13. Edit tags, then click another row — Save tags / Discard / Keep editing. Escape keeps editing.
14. Cover Browse picks an image; typed path still works; drop hint is visible.
15. Trash one or many — confirm (FR-309), then Undo toast restores the file(s).
16. Move to cold storage — toast Undo returns the file to the previous room.
17. Success toasts fade; error and Undo stay; hover pauses; Escape dismisses the top toast.
18. Ingest Download stays disabled until the URL is `http(s)://…`.
19. Start Identify / Rebuild / Download — Cancel in the status strip; progress stays honest; toast says cancelled.
20. Identify a 0.70–0.85 pair — review card: Same work / Keep both / Dismiss. Re-Identify does not nag a decided pair.

### From the play-queue pass
21. Double-click a row in a sorted/searched list — Next walks the remainder in that order. ⌘← / ⌘→ skip previous/next; ← / → still seek ±10s.
22. Play next and Add to queue from the row `…`, right-click, selection bar (2+), and ⌘K. Play next inserts ahead of Add to queue.
23. Expand now playing (cover or chevron) — Now playing + Next up. Move up/down, remove, Clear. Jump a Next-up row by clicking it.
24. Shuffle and Repeat (off → all → one) on the player pill. Repeat one replays the current file. Repeat all wraps the list that was playing.
25. Let a track finish — the next file loads immediately (no gapless preload; the engine is still one file at a time).
26. Quit and relaunch — queue, shuffle, and repeat persist. A missing or unplayable queued file is skipped, not selected.
27. Tokens follow the Stamati design system. Shuffle/repeat use `IconButton` `active` (secondary fill) when on; play uses `primary`.

### From the full-file waveform pass
28. Play a track — the solid 10px bar stays; a dim peak shape fills in after a beat. Played portion is `--primary`. The 2px playhead and click/drag seek are unchanged.
29. Expand now playing — a taller read-only waveform appears above the queue. It is not a second scrubber.
30. Seek while peaks are still loading — the current solid fill is there; peaks replace it when ready, without a jump in the playhead.
31. A damaged or tiny silent file keeps the solid bar (no empty scribble).
32. Quit and replay the same file — peaks appear immediately from the disk cache. After touching the file (mtime/size) they recompute.
33. List scrolling stays as it was. Row waveform thumbnails are not in this pass.

### From the layout primitives pass
34. Inbox / Collection / DJ / Cold headers sit on the same left spine as the column titles and rows (20px pane padding). Titlebar clearance is still there on macOS.
35. Settings and Setup stay 640-wide with 32px page padding. Inspector uses compact 12px padding; section cards stay 20px.
36. Empty rooms, the selection bar, toasts, the player pill, and ⌘K use the same `xs`–`2xl` gaps — nothing should look newly cramped or newly loose.
37. Sort menu, segmented Settings tabs, and sidebar counts still align. No transform / scale was added.

### From the press / motion pass
38. Press a text button and an icon button — the painted surface shrinks about 1px and darkens, then releases on mouse up. Disabled buttons do not move.
39. ⌘K, list selection, and sidebar clicks stay instant. Sort menu and row `…` menu fade in; they do not scale (gpuix cannot).
40. Success toast fades in above the player. Older toasts stack with a gap, not a Sonner scale. Dismiss is instant.
41. Expand now playing — the card fades in; the pill does not animate its height.
42. `MUSE_REDUCED_MOTION=1` — press is opacity only; overlays appear without a fade.

### From the playback-speed pass
43. The player has a `1×` chip after volume. Click cycles 0.5–2; shift-click (or Home) returns to 1×. Non-1× uses the secondary fill with readable foreground text, not `--accent` as text.
44. At 2× the same file finishes in about half the wall-clock time and sounds higher. Pitch is not preserved (no time-stretch in the engine). See [playback.md](./playback.md).
45. Quit and relaunch — the last speed is still selected.

### From the usability / color pass
46. Click every control: sidebar rooms, Sort, search, Rebuild/Identify/Download, list row, cover play, row `…`, inspector Save / Play / toggles / Trash, Settings tabs and Browse, ⌘K rows, toasts, player transport, volume, speed chip. The press-inset shrink must not swallow the click.
47. Scroll a long Inbox list, a long inspector, Settings with many fields, a long queue, and a long ⌘K result list. Wheel over a filled button inside the pane still scrolls the pane. Nested scrollers should not fight.
48. Selected row is a blue wash (`fill.selection`), not the same gray as hover. Menus sit slightly above cards. Muted captions stay readable on the player pill.

### From the player-bar redesign
53. Layout is three groups: art + title/artist on the left, shuffle / prev / play (40px) / next / repeat over a wide seek in the center, volume / speed / queue / inspector on the right. Hits are ≥32px. Transport uses `IconButton` from the usability pass.
54. Drag the seek from the first pixel of the track to the last; the playhead follows the pointer (painted bounds, not chrome insets). Drag off the bar — window capture still scrubs. Release commits. Hover shows a time chip. Remaining is `-m:ss`.
55. Space on Play pauses. ← / → on the focused seek skip 10s; on volume they change the level. `MUSE_REDUCED_MOTION=1` keeps press as opacity only.
56. Queue toggle opens the now-playing card. Inspector toggle opens the metadata pane. Cover art is 40px.

### From the consistency / accessibility pass
57. Select a track, then arrow so the same row is focused — it stays the blue `fill.selection` wash with a `--ring`, not the gray hover.
58. Shuffle, Repeat, and Inspector when on: blue selection wash + brighter icon, not the same gray as hovering the off state.
59. Non-1× speed chip: hover is a lighter wash than the secondary fill. Menu rows: hover is clearly above the raised menu surface.
60. Tab to a small icon button (row `…`, queue move) — the hit is ~40px; the glyph stays 24/32. Toggle rows and menu items are 40px tall.
61. Column header and status bar: content starts on the 20px spine; a single divider line, not a boxed border.
62. VoiceOver: DJ switch is a checked switch, not selected. Shuffle on announces pressed. Open a row `…` menu — first item is focused; arrows / Home / End move; Enter picks; Space still play/pauses.

---

## Contrast (declared tokens, not painted)

Computed from `theme.ts` against `color.canvas` `#0A0A0A`:

| Pair | Approx. ratio | Bar |
| --- | --- | --- |
| `text` `#F5F5F5` on canvas | ~18.5:1 | Passes 4.5:1 |
| `secondary` `#A3A3A3` on canvas | ~8.5:1 | Passes |
| `mutedForeground` on canvas / card / hovered row / selected row | 7.9 / 7.3 / 6.1 / 6.8:1 | Passes. Was `tertiary` `#737373` (4.18:1 on canvas, 2.90:1 on a focused row); `theme.test.ts` now computes every pair |
| `muted` `#525252` on canvas | ~2.8:1 | Fails 4.5:1 — do not use for essential text. Inspector identity used this; now secondary |
| `text` on `raised` `#161616` | ~16.5:1 | Passes |
| White label on `#007BFF` | ~3.2:1 | Fails 4.5:1 for small text; play icon is large / graphic (3:1 UI). Left as brand; do not put 13px text on the fill |

Painted contrast is **Not verified**.

### From the AccessKit pass
48. Tab through sidebar, inspector toggle, Sort, search, settings tabs, player (cover, prev, play/pause, next, seek, volume, shuffle, repeat, now-playing chevron). Each shows a `--ring` hairline while focused.
49. With Play focused, Space pauses; with volume focused, ← / → change volume and VoiceOver reads the percent. Unfocused window Space still toggles play.
50. VoiceOver: play a track — “Now playing {title}, {artist}”. Pause — “Paused …”. Change track — the status node updates.
51. Track list: arrows move the focused row; VoiceOver names title, artist, time, and Unplayable when it applies. Row `…` is “Track actions”.
52. Expand now playing — queue rows, Play {title}, move/remove, Clear. Settings tabs: ← / → / Home / End.
