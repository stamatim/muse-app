# ADR-0013: macOS first, Linux target, no Windows

Status: **Accepted**

## Decision

macOS is the first platform. Linux is a supported target for a later build. Windows is not supported.

## Context

Rekordbox does not exist on Linux, so the DJ workflow lives on Mac. gpuix renders via Metal on macOS and Vulkan on Linux.

## Consequences

- No Mac-only APIs outside a replaceable native layer (NFR-502).
- No Windows CI, builds, or fixes (NFR-503).
