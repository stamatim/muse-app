import { describe, expect, test } from "@effect/vitest"

import { formatBpm, parseBpm } from "../bpm.ts"

describe("bpm parse and format", () => {
  test("accepts tag spellings DJs actually write", () => {
    expect(parseBpm("128")).toBe(128)
    expect(parseBpm("128.5")).toBe(128.5)
    expect(parseBpm("128 BPM")).toBe(128)
    expect(parseBpm("128bpm")).toBe(128)
    expect(parseBpm("128,5")).toBe(128.5)
    expect(parseBpm(174)).toBe(174)
  })

  test("rejects empty and out-of-range values", () => {
    expect(parseBpm("")).toBeNull()
    expect(parseBpm("  ")).toBeNull()
    expect(parseBpm("fast")).toBeNull()
    expect(parseBpm("10")).toBeNull()
    expect(parseBpm("900")).toBeNull()
    expect(parseBpm(Number.NaN)).toBeNull()
  })

  test("format drops trailing zeros", () => {
    expect(formatBpm(128)).toBe("128")
    expect(formatBpm(128.0)).toBe("128")
    expect(formatBpm(128.5)).toBe("128.5")
    expect(formatBpm(null)).toBe("")
  })
})
