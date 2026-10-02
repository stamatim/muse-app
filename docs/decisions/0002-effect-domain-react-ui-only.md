# ADR-0002: Effect owns the library domain; React is UI only

Status: **Accepted**

## Decision

Library workflows (ingest, identity policy, processed gate, collection vs DJ library, errors) are written in Effect. React components render state and dispatch intents; they hold no library rules.

## Context

The library spine is a set of file-moving workflows that must fail safely (NFR-301). Keeping them out of the renderer makes them testable without a GPU (NFR-305).

## Consequences

- Domain tests run headless in CI.
- Rust decides *whether* two files are the same work; Effect decides *what to do* about it (see ADR-0004).
