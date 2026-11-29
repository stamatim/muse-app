import { defineConfig } from "vitest/config"

// Run through `bun --bun vitest`: the domain uses `bun:sqlite`.
export default defineConfig({
  test: { include: ["src/**/__test__/*.test.ts"] },
})
