# Design-system snapshot

Vendored source for Muse’s gpuix theme. gpuix cannot consume CSS, so `scripts/sync-ds-tokens.ts` turns these files into `apps/desktop/src/theme.generated.ts`.

| File | Role |
| --- | --- |
| `tokens.json` | Registry item from `apps/registry/public/r/tokens.json` (`cssVars.light` / `cssVars.dark`) |
| `tokens.css` | CSS source of truth from `apps/registry/styles/tokens.css` |
| `hex.json` | sRGB fallbacks from the design-system generator (`apps/docs/examples/tokens/css-vars.ts` `hex`) |

Refresh from a local clone of `stamatim/design-system`:

```bash
bun run ds:refresh-snapshot -- /path/to/design-system
```

Then regenerate the TypeScript theme:

```bash
bun run ds:sync-tokens
```

The GitHub App token on this machine cannot read the private design-system repo. Point `ds:refresh-snapshot` at a local checkout, or replace the files in this directory by hand.
