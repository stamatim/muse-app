# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`CONTEXT.md`** at the repo root: the glossary of Muse's domain language.
- **`docs/decisions/`**: this repo's ADRs. Read the ones that touch the area you're about to work in.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

This is a single-context repo. ADRs live in `docs/decisions/`, not `docs/adr/`:

```
/
├── CONTEXT.md
├── docs/decisions/
│   ├── 0001-desktop-app-on-gpuix-gpui.md
│   └── 0002-effect-domain-react-ui-only.md
├── apps/
└── packages/
```

New ADRs go in `docs/decisions/` and follow its `NNNN-kebab-title.md` numbering.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0005 (folders are source of truth), but worth reopening because…_
