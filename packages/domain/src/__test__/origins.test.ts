import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"

import { cleanEdits, mergeTags } from "../origins.ts"

describe("which Origin a tag comes from", () => {
  it("is the user, then Beatport, then Spotify, then the file", () => {
    const from = {
      File: { title: "file", artist: "file", album: "file", label: "file" },
      Spotify: { title: "spotify", artist: "spotify", album: "spotify" },
      Beatport: { title: "beatport", artist: "beatport" },
      You: { title: "you" },
    }
    const { tags, origins } = mergeTags(from)
    expect(tags).toMatchObject({ title: "you", artist: "beatport", album: "spotify", label: "file", isrc: null })
    expect(origins).toMatchObject({ title: "You", artist: "Beatport", album: "Spotify", label: "File", isrc: null })
  })

  it("skips an empty value, unless the user cleared it", () => {
    const from = { File: { title: "file", label: "file" }, Beatport: { title: " ", label: null }, You: { label: null } }
    const { tags, origins } = mergeTags(from)
    expect(tags).toMatchObject({ title: "file", label: null })
    expect(origins).toMatchObject({ title: "File", label: "You" })
  })
})

describe("what is kept of an edit", () => {
  it.effect("is one line without spaces around it", () =>
    Effect.gen(function* () {
      const edits = { title: "  Night\n\0Ferry ", label: "   ", remixer: null }
      expect(yield* cleanEdits("", edits)).toEqual({ title: "Night Ferry", label: null, remixer: null })
    }),
  )

  it.effect.each(["2024", "2024-02", "2024-02-29", "0099-01-01"])("%s is a date", (date) =>
    Effect.gen(function* () {
      expect(yield* cleanEdits("", { date })).toEqual({ date })
    }),
  )

  it.effect.each(["May 2024", "2024-13", "2023-02-29", "2024-5-3", "3/5/2024", "24"])("%s is not a date", (date) =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(cleanEdits("", { date }))).toMatchObject({ field: "date", reason: "not a date" })
    }),
  )

  it.effect("has a limit", () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(cleanEdits("", { title: "x".repeat(501) }))).toMatchObject({ reason: "too long" })
    }),
  )
})
