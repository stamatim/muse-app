import { describe, expect, test } from "bun:test"
import type { LibraryTrack } from "@muse/contract"

import { indexLibrary, searchLibrary, windowOf } from "./library-table.ts"

const track = (n: number, overrides: Partial<LibraryTrack> = {}): LibraryTrack => ({
  path: `Library/Artist ${n} - Title ${n}.aiff`,
  fileName: `Artist ${n} - Title ${n}.aiff`,
  title: `Title ${n}`,
  artist: `Artist ${n}`,
  label: `Label ${n % 50}`,
  catalogNumber: `CAT${String(n).padStart(5, "0")}`,
  format: "aiff",
  durationSecs: 300,
  rekordbox: { state: "clear", machines: [], unreadable: [], behind: [], paths: [] },
  ...overrides,
})

/** A Library the size the spec asks to stay smooth at. */
const TEN_THOUSAND = Array.from({ length: 10_000 }, (_, n) => track(n))

const paths = (tracks: readonly LibraryTrack[]) => tracks.map(({ path }) => path)

describe("searching the Library", () => {
  const library = [
    track(1, { title: "Night Ferry", artist: "Halden Rue, Saule", label: "Undertow", catalogNumber: "UND001" }),
    track(2, { title: "Oxbow", artist: "Noor Hask", label: "Riverside", catalogNumber: "RVR-042" }),
    track(3, { title: "Café Noir", artist: "Élodie", label: null, catalogNumber: null }),
    track(4, { title: null, fileName: "untitled bounce.wav", artist: null, label: null, catalogNumber: null }),
  ]
  const index = indexLibrary(library)
  const find = (text: string) => paths(searchLibrary(index, text))

  test("covers title, artist, label and catalog number", () => {
    expect(find("ferry")).toEqual([library[0]!.path])
    expect(find("noor")).toEqual([library[1]!.path])
    expect(find("undertow")).toEqual([library[0]!.path])
    expect(find("rvr-042")).toEqual([library[1]!.path])
  })

  test("the file's name when there is no title, as that is what the row shows", () => {
    expect(find("bounce")).toEqual([library[3]!.path])
    expect(find("artist 1 title")).toEqual([])
  })

  test("not the path or format", () => {
    expect(find("aiff")).toEqual([])
    expect(find("library")).toEqual([])
  })

  test("needs every word, in any field and any order", () => {
    expect(find("saule undertow")).toEqual([library[0]!.path])
    expect(find("saule riverside")).toEqual([])
  })

  test("ignores case and accents", () => {
    expect(find("CAFE elodie")).toEqual([library[2]!.path])
  })

  test("blank text shows everything, in order", () => {
    expect(find("   ")).toEqual(paths(library))
  })

  test("indexes 10,000 tracks quickly enough to redo on every change to the Library", () => {
    const start = performance.now()
    indexLibrary(TEN_THOUSAND)
    expect(performance.now() - start).toBeLessThan(50)
  })

  test("stays within a frame at 10,000 tracks", () => {
    const big = indexLibrary(TEN_THOUSAND)
    const times: number[] = []
    for (const text of ["a", "ar", "art", "artist 99", "cat0999", "label 7", "nothing like this"]) {
      const start = performance.now()
      searchLibrary(big, text)
      times.push(performance.now() - start)
    }
    expect(Math.max(...times)).toBeLessThan(16)
    expect(paths(searchLibrary(big, "cat09999"))).toEqual([TEN_THOUSAND[9999]!.path])
  })
})

describe("the rows to draw", () => {
  const ROW = 56

  test("only those in view, and a few either side", () => {
    expect(windowOf({ scrollTop: 0, height: 560, rowHeight: ROW, count: 10_000 })).toEqual({ start: 0, end: 16 })
    expect(windowOf({ scrollTop: ROW * 5000, height: 560, rowHeight: ROW, count: 10_000 })).toEqual({
      start: 4994,
      end: 5016,
    })
  })

  test("never past either end", () => {
    expect(windowOf({ scrollTop: ROW * 9_990, height: 560, rowHeight: ROW, count: 10_000 })).toEqual({
      start: 9984,
      end: 10_000,
    })
    expect(windowOf({ scrollTop: -40, height: 560, rowHeight: ROW, count: 3 })).toEqual({ start: 0, end: 3 })
    expect(windowOf({ scrollTop: 0, height: 560, rowHeight: ROW, count: 0 })).toEqual({ start: 0, end: 0 })
  })

  test("the same handful wherever the list is scrolled", () => {
    for (let scrollTop = 0; scrollTop < ROW * 10_000; scrollTop += 7_919) {
      const { start, end } = windowOf({ scrollTop, height: 900, rowHeight: ROW, count: 10_000 })
      expect(end - start).toBeLessThanOrEqual(Math.ceil(900 / ROW) + 13)
    }
  })
})
