import { describe, expect, test } from "bun:test"

import { coverMime, coverPickHint, isCoverFile } from "./file-picker.ts"

describe("cover file picker", () => {
  test("accepts common image extensions and maps mime", () => {
    expect(isCoverFile("/art.jpg")).toBe(true)
    expect(isCoverFile("/art.PNG")).toBe(true)
    expect(isCoverFile("/art.webp")).toBe(true)
    expect(isCoverFile("/song.wav")).toBe(false)
    expect(coverMime("/art.png")).toBe("image/png")
    expect(coverMime("/art.jpg")).toBe("image/jpeg")
    expect(coverPickHint()).toContain("drop a file")
  })
})
