import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"

import { cropPngToSquare, inspectCover, isBaselineJpeg, normaliseCover } from "../cover.ts"
import { picture } from "./pictures.ts"

const pixelsOf = async (bytes: Uint8Array) => {
  // One pixel per image, so an average tells which part survived the crop.
  const url = await new Bun.Image(bytes).resize(1, 1).png().bytes()
  return inspect(url)
}
const inspect = async (png: Uint8Array) => {
  const { inflateSync } = await import("node:zlib")
  const file = Buffer.from(png)
  for (let at = 8; at < file.length; at += 12 + file.readUInt32BE(at)) {
    if (file.toString("latin1", at + 4, at + 8) === "IDAT") {
      const raw = inflateSync(file.subarray(at + 8, at + 8 + file.readUInt32BE(at)))
      return [raw[1]!, raw[2]!, raw[3]!]
    }
  }
  throw new Error("no pixels")
}

describe("cover rules", () => {
  it.effect.each([
    ["png", 800, 800, 800],
    ["webp", 2000, 2000, 1400],
    ["jpeg", 3000, 3000, 1400],
    ["jpeg", 1600, 900, 900],
    ["png", 900, 1600, 900],
    ["png", 4000, 2500, 1400],
    ["jpeg", 500, 500, null],
    ["jpeg", 1400, 1400, null],
    ["png", 500, 500, 500],
    ["jpeg", 501, 500, 500],
  ] as const)("%s %d×%d", ([format, width, height, side]) =>
    Effect.gen(function* () {
      const out = yield* normaliseCover(yield* picture(format, width, height))
      if (side === null) return expect(out).toBeNull()
      expect(yield* inspectCover(out!)).toEqual({ width: side, height: side, conforms: true })
      expect(yield* normaliseCover(out!)).toBeNull()
    }),
  )

  it.effect("a progressive JPEG is rewritten as baseline", () =>
    Effect.gen(function* () {
      const progressive = yield* picture("progressive", 800, 800)
      expect(isBaselineJpeg(progressive)).toBe(false)
      const out = yield* normaliseCover(progressive)
      expect(isBaselineJpeg(out!)).toBe(true)
    }),
  )

  it.effect.each([
    ["png", 499, 499],
    ["jpeg", 1280, 480],
  ] as const)("%s %d×%d is too small, and is never enlarged", ([format, width, height]) =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(normaliseCover(yield* picture(format, width, height)))).toBe("too small")
    }),
  )

  it.effect.each([[""], ["not an image"], ["ÿØÿ"]])("%j is unreadable", ([text]) =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(normaliseCover(Buffer.from(text, "latin1")))).toBe("unreadable")
    }),
  )

  it.effect("a wide image keeps its middle", () =>
    Effect.gen(function* () {
      // Red left third, green middle, blue right.
      const out = yield* normaliseCover(yield* picture("bands", 1800, 600))
      const [r, g, b] = yield* Effect.promise(() => pixelsOf(out!))
      expect(g).toBeGreaterThan(200)
      expect(r).toBeLessThan(40)
      expect(b).toBeLessThan(40)
    }),
  )

  it.effect("the crop undoes every PNG row filter", () =>
    Effect.gen(function* () {
      const plain = yield* picture("filters", 12, 10)
      const cropped = cropPngToSquare(plain, 10)
      const again = cropPngToSquare(cropped, 10)
      expect(Buffer.from(again).equals(Buffer.from(cropped))).toBe(true)
      const meta = yield* Effect.promise(() => new Bun.Image(cropped).metadata())
      expect(meta).toMatchObject({ width: 10, height: 10 })
      // The middle 10 columns of 12 start at column 1; `filters` paints each pixel (x*20, y*20, 7).
      const { inflateSync } = yield* Effect.promise(() => import("node:zlib"))
      const file = Buffer.from(cropped)
      let raw = Buffer.alloc(0)
      for (let at = 8; at < file.length; at += 12 + file.readUInt32BE(at)) {
        if (file.toString("latin1", at + 4, at + 8) === "IDAT")
          raw = inflateSync(file.subarray(at + 8, at + 8 + file.readUInt32BE(at)))
      }
      for (let y = 0; y < 10; y++)
        for (let x = 0; x < 10; x++)
          expect([...raw.subarray(y * 31 + 1 + x * 3, y * 31 + 4 + x * 3)]).toEqual([(x + 1) * 20, y * 20, 7])
    }),
  )
})
