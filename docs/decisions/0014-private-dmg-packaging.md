# ADR-0014: Private `.dmg` packaging

Status: **Accepted**

## Decision

DJ friends get Muse as a private Mac `.dmg`. The first builds are **unsigned and not notarized**. Code signing and notarization come **later**. No Homebrew, app store, or auto-update in v1.

## Context

The release path is private tool, then a couple of DJ friends, then public later. Distribution only needs to reach a handful of Macs.

## Consequences

- Updates are manual (a new `.dmg`) for v1.
- Friends must get past macOS Gatekeeper by hand the first time they open an unsigned build.
- Signing and notarization are a later-phase requirement (NFR-703), needed before a public release.
