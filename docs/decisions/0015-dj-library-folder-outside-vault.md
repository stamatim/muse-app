# ADR-0015: DJ-library folder can sit outside the vault

Status: **Accepted**

## Decision

The DJ-library folder is any path the user configures, inside or outside the vault. The toggle still moves the one file on and off (ADR-0010), and custom metadata still follows the track by identity in the vault's `.muse/` (ADR-0007).

## Context

The DJ-library folder is a Muse setting. The product owner confirmed it is not restricted to the vault.

## Consequences

- Moves between the collection and the DJ-library folder may cross folders or volumes; they must stay interruption-safe (NFR-301).
- `.muse/` stays in the vault, so the DJ-library folder holds audio files only (FR-605).
- Copying the vault does not carry DJ-library files stored outside it (NFR-406).
