import { describe, expect, test } from "@effect/vitest"

import { formatFilename, sanitizeFilename } from "../filename.ts"

describe("filename", () => {
  test("renders the default pattern", () => {
    expect(formatFilename("{artist} - {title}", { artist: "Dusk", title: "Night Bus" }, "wav")).toBe(
      "Dusk - Night Bus.wav",
    )
  })

  test("refuses to rename without artist and title", () => {
    expect(formatFilename("{artist} - {title}", { artist: "Dusk", title: "" }, "wav")).toBeNull()
    expect(formatFilename("{artist} - {title}", { artist: "", title: "Night Bus" }, "wav")).toBeNull()
  })

  test("strips characters that break a vault in Finder", () => {
    expect(sanitizeFilename("a/b:c*?.wav")).toBe("a b c .wav")
  })
})
