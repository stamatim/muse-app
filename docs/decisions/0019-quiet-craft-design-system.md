# ADR-0019: The UI follows Quiet Craft

Status: **Accepted** (replaces the `stamatim/design-system` snapshot in `design/ds-snapshot/`)

## Decision

Muse's UI follows the user's Quiet Craft design system (https://claude.ai/artifact/TQA5dnSGRuZ4dntJNoTK5R): its tokens, typography (Geist, Geist Mono, Instrument Serif), motion, and component guidelines. It does not use the `stamatim/design-system` registry.

## Consequences

- `design/ds-snapshot/`, `scripts/sync-ds-tokens.ts`, and `scripts/refresh-ds-snapshot.ts` are removed.
- Fonts are bundled with the app rather than loaded from Google Fonts, because Muse must work offline.
