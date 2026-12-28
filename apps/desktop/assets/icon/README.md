# App icon

A single record with Muse's M on a blue label: one honest copy of each track, ready for the booth.

- `muse-icon.svg`: the icon, for 64 px and up.
- `muse-icon-small.svg`: a simpler version for 16 and 32 px, with bolder grooves, a bigger label and no M.
- `muse-icon-dark.svg`, `muse-icon-mono.svg`: dark and monochrome versions, kept as sources for an Icon Composer `.icon` file later. The `.iconset` macOS uses today has no dark or tinted variants.
- `AppIcon.iconset/`: the PNGs `electrobun.config.ts` points at. Electrobun turns them into `AppIcon.icns` at build time.

The SVGs are generated, because the grooves are drawn in a loop. To change the icon, edit `generate.ts`, then:

```bash
bun apps/desktop/assets/icon/generate.ts
apps/desktop/assets/icon/render.sh
```
