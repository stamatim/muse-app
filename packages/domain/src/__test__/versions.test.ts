import { describe, expect, test } from "@effect/vitest"

import { versionLikeness } from "../versions.ts"

const track = (artist: string | null, title: string | null) => ({ artist, title })

describe("whether two WIPs look like Versions of one track", () => {
  test("the same artist and title do", () => {
    expect(versionLikeness(track("Noor Hask", "Oxbow"), track("Noor Hask", "Oxbow"))).toBeGreaterThan(0)
  })

  test("a version number, mixdown or master note in the title doesn't matter", () => {
    for (const title of [
      "Oxbow v3",
      "Oxbow (v2)",
      "Oxbow - Final Mixdown",
      "Oxbow [master 2]",
      "oxbow_v4",
      "Oxbow WIP",
    ]) {
      expect(versionLikeness(track("Noor Hask", "Oxbow"), track("Noor Hask", title)), title).toBeGreaterThan(0)
    }
  })

  test("case, accents and punctuation don't matter", () => {
    expect(versionLikeness(track("NOOR HÄSK", "Oxbow!"), track("noor hask", "oxbow"))).toBeGreaterThan(0)
  })

  test("a small typo still does", () => {
    expect(versionLikeness(track("Noor Hask", "Riverbend"), track("Noor Hask", "Riverbnd"))).toBeGreaterThan(0)
  })

  test("a different title doesn't", () => {
    expect(versionLikeness(track("Noor Hask", "Oxbow"), track("Noor Hask", "Meander"))).toBe(0)
  })

  test("a different artist doesn't", () => {
    expect(versionLikeness(track("Noor Hask", "Oxbow"), track("Lio Brand", "Oxbow"))).toBe(0)
  })

  test("a missing artist or title doesn't", () => {
    expect(versionLikeness(track(null, "Oxbow"), track("Noor Hask", "Oxbow"))).toBe(0)
    expect(versionLikeness(track("Noor Hask", ""), track("Noor Hask", ""))).toBe(0)
    expect(versionLikeness(track("Noor Hask", "v2"), track("Noor Hask", "v3"))).toBe(0)
  })

  test("a remix named in the title is another track", () => {
    expect(versionLikeness(track("Noor Hask", "Oxbow"), track("Noor Hask", "Oxbow (Lio Brand Remix)"))).toBe(0)
  })

  test("closer is likelier", () => {
    const exact = versionLikeness(track("Noor Hask", "Riverbend"), track("Noor Hask", "Riverbend v2"))
    const typo = versionLikeness(track("Noor Hask", "Riverbend"), track("Noor Hask", "Riverbnd"))
    expect(exact).toBeGreaterThan(typo)
  })
})
