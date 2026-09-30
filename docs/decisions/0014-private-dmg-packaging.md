# ADR-0014: Private `.dmg` packaging

Status: **Accepted**

## Decision

DJ friends get Muse as a private Mac `.dmg`. No Homebrew, app store, or auto-update in v1.

## Context

The release path is private tool, then a couple of DJ friends, then public later. Distribution only needs to reach a handful of Macs.

## Consequences

- Updates are manual (a new `.dmg`) for v1.
- Signing and notarization are open (OQ-N701).
