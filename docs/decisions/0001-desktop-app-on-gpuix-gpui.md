# ADR-0001: Desktop app on gpuix / gpui

Status: **Superseded by ADR-0017**

## Decision

Muse is a desktop app whose UI is React/TypeScript rendered by [gpuix](https://github.com/remorses/gpuix) (`@gpuix/react`) onto [gpui](https://github.com/zed-industries/zed/tree/main/crates/gpui), running on Bun. No Electron, no webview, no local browser site.

## Context

The UI bar (NFR-601) and 10,000+ track lists (NFR-101) need GPU rendering and low memory. Electron/webviews carry a Chromium process. Writing screens directly in Rust gpui would slow UI work; React via gpuix keeps UI in TypeScript while the retained tree lives in Rust (napi-rs).

## Consequences

- Memory is larger than a pure-Rust gpui app (Bun + React heap) but far below Electron.
- UI components are local styled wrappers over gpuix primitives (shadcn-style, variants as props), not Tailwind or DOM. See NFR-602.
- A future Expo mobile app cannot reuse gpuix components; TypeScript domain code can be shared.
- Muse depends on gpuix's maturity and Linux (Vulkan) support for NFR-502.
