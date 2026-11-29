import { describe, expect, test } from "@effect/vitest"

import { formatFilename, libraryFilename, sanitizeFilename } from "../filename.ts"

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

describe("Library filename", () => {
  test.each([
    ["Dusk", "Night Bus", "MP3", "Dusk - Night Bus.mp3"],
    ["Ayla Moor; Brennt", "Ember Line (Kiro Remix)", "aiff", "Ayla Moor, Brennt - Ember Line (Kiro Remix).aiff"],
    ["Ayla Moor, Brennt", "X", "mp3", "Ayla Moor, Brennt - X.mp3"],
    ["Ayla Moor / Brennt", "X", "mp3", "Ayla Moor, Brennt - X.mp3"],
    ["A feat. B", "X", "mp3", "A, B - X.mp3"],
    ["A ft B", "X", "mp3", "A, B - X.mp3"],
    ["A (featuring B)", "X", "mp3", "A, B - X.mp3"],
    ["A; A; B", "X", "mp3", "A, B - X.mp3"],
    ["Above & Beyond", "X", "mp3", "Above & Beyond - X.mp3"],
    ["Defeat", "Left Ft", "mp3", "Defeat - Left Ft.mp3"],
    ["AC/DC", 'What? *Really*: "Yes" <1|2>\\', "mp3", "AC_DC - What_ _Really__ _Yes_ _1_2__.mp3"],
    [".38 Special", "X", "mp3", "_38 Special - X.mp3"],
    ["  A  ", " B   C ", "mp3", "A - B C.mp3"],
    ["Beyonce\u0301", "X", "mp3", "Beyonc\u00e9 - X.mp3"],
    ["A", "Mr.", "mp3", "A - Mr..mp3"],
  ])("%j, %j", (artist, title, ext, expected) => {
    expect(libraryFilename({ artist, title }, ext)).toBe(expected)
  })

  test.each([
    [null, "X"],
    ["A", null],
    [" ; ", "X"],
    ["A", "  "],
  ])("needs an artist and a title (%j, %j)", (artist, title) => {
    expect(libraryFilename({ artist, title }, "mp3")).toBeNull()
  })

  test("a long name is cut to what a disk allows, between characters", () => {
    const name = libraryFilename({ artist: "A", title: "\u{1F3B5}".repeat(200) }, "mp3")!
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(204)
    expect(Buffer.from(name).toString()).toBe(name)
    expect(name.endsWith(".mp3")).toBe(true)
  })
})
