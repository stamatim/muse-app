import { describe, expect, test } from "@effect/vitest"

import { formatKey, parseKey, resolveKeyNotation, type CamelotKey } from "../musical-key.ts"

const camelot = (input: string, expected: CamelotKey) => {
  expect(parseKey(input)?.camelot).toBe(expected)
}

describe("musical key conversion", () => {
  test("Camelot spellings normalize to an unpadded code", () => {
    camelot("8A", "8A")
    camelot("8a", "8A")
    camelot("08A", "8A")
    camelot("8 A", "8A")
    camelot("12B", "12B")
    camelot("01b", "1B")
  })

  test("Open Key 1m / 1d maps onto Camelot 8A / 8B", () => {
    camelot("1m", "8A")
    camelot("1M", "8A")
    camelot("1d", "8B")
    camelot("1D", "8B")
    camelot("01m", "8A")
    camelot("2m", "9A")
    camelot("2d", "9B")
    camelot("12m", "7A")
    camelot("12d", "7B")
    camelot("6m", "1A")
    camelot("6d", "1B")
  })

  test("musical spellings cover short, long, and accidental forms", () => {
    camelot("Am", "8A")
    camelot("A min", "8A")
    camelot("A minor", "8A")
    camelot("A-min", "8A")
    camelot("Amin", "8A")
    camelot("A MINOR", "8A")
    camelot("A", "11B")
    camelot("Amaj", "11B")
    camelot("A major", "11B")
    camelot("C", "8B")
    camelot("C major", "8B")
    camelot("F#m", "11A")
    camelot("F# min", "11A")
    camelot("Gb minor", "11A")
    camelot("Db", "3B")
    camelot("C#", "3B")
    camelot("Dbm", "12A")
    camelot("C#m", "12A")
    camelot("Bb", "6B")
    camelot("A#", "6B")
    camelot("Abm", "1A")
    camelot("G#m", "1A")
    camelot("H", "1B")
    camelot("Hm", "10A")
    camelot("F♯m", "11A")
    camelot("E♭", "5B")
  })

  test("combined tag strings pick the first parseable token", () => {
    camelot("8A / Am", "8A")
    camelot("Am / 8A", "8A")
    camelot("1m | A minor", "8A")
    camelot("(8A)", "8A")
  })

  test("unknown text is rejected", () => {
    expect(parseKey("")).toBeNull()
    expect(parseKey("   ")).toBeNull()
    expect(parseKey("banana")).toBeNull()
    expect(parseKey("13A")).toBeNull()
    expect(parseKey("0A")).toBeNull()
    expect(parseKey("8C")).toBeNull()
    expect(parseKey("X minor")).toBeNull()
  })

  test("formatKey converts both ways from the canonical Camelot store", () => {
    expect(formatKey("8A", "camelot")).toBe("8A")
    expect(formatKey("8A", "musical")).toBe("Am")
    expect(formatKey("8B", "musical")).toBe("C")
    expect(formatKey("11A", "musical")).toBe("F#m")
    expect(formatKey("3B", "musical")).toBe("Db")
    expect(formatKey("Am", "camelot")).toBe("8A")
    expect(formatKey("1m", "musical")).toBe("Am")
    expect(formatKey(null, "camelot")).toBe("")
    expect(formatKey("nope", "musical")).toBe("")
  })

  test("every Camelot slot has a musical spelling and parses back", () => {
    for (let n = 1; n <= 12; n++) {
      for (const mode of ["A", "B"] as const) {
        const code = `${n}${mode}` as CamelotKey
        const musical = formatKey(code, "musical")
        expect(musical).not.toBe("")
        expect(parseKey(musical)?.camelot).toBe(code)
        expect(parseKey(code)?.order).toBe((n - 1) * 2 + (mode === "A" ? 0 : 1))
      }
    }
  })

  test("key notation defaults to Camelot", () => {
    expect(resolveKeyNotation(undefined)).toBe("camelot")
    expect(resolveKeyNotation(null)).toBe("camelot")
    expect(resolveKeyNotation("camelot")).toBe("camelot")
    expect(resolveKeyNotation("musical")).toBe("musical")
    expect(resolveKeyNotation("other")).toBe("camelot")
  })
})
