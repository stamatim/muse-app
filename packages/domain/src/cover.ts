import { Effect } from "effect"
import { deflateSync, inflateSync } from "node:zlib"

/** ADR-0008's cover rules: square, baseline JPEG, 500–1400 px, never enlarged. */
export const COVER_MIN = 500
export const COVER_MAX = 1400

const QUALITY = 92
/** Larger than any real cover; stops a hostile image from filling memory. */
const MAX_PIXELS = 100_000_000

export type CoverFacts = {
  readonly width: number
  readonly height: number
  /** Already exactly what Muse would write. */
  readonly conforms: boolean
}

export type CoverProblem = "too small" | "unreadable"

const open = (bytes: Uint8Array) => new Bun.Image(bytes, { maxPixels: MAX_PIXELS })

/** A baseline JPEG with colours every player understands. Null when it is another kind of file. */
export const isBaselineJpeg = (bytes: Uint8Array): boolean => {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 2
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return false
    const marker = bytes[at + 1]!
    if (marker === 0xff) {
      at += 1
      continue
    }
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
    if (isFrame) {
      const components = bytes[at + 9]!
      return marker === 0xc0 && (components === 1 || components === 3)
    }
    at += 2 + view.getUint16(at + 2)
  }
  return false
}

export const inspectCover = (bytes: Uint8Array): Effect.Effect<CoverFacts, CoverProblem> =>
  Effect.tryPromise({
    try: async () => {
      const { width, height, format } = await open(bytes).metadata()
      const conforms =
        format === "jpeg" && width === height && width >= COVER_MIN && width <= COVER_MAX && isBaselineJpeg(bytes)
      return { width, height, conforms }
    },
    catch: (): CoverProblem => "unreadable",
  })

/** The cover to write, or null when the bytes already conform. */
export const normaliseCover = (bytes: Uint8Array): Effect.Effect<Uint8Array | null, CoverProblem> =>
  Effect.gen(function* () {
    const { width, height, conforms } = yield* inspectCover(bytes)
    if (conforms) return null
    const shortest = Math.min(width, height)
    if (shortest < COVER_MIN) return yield* Effect.fail<CoverProblem>("too small")
    const side = Math.min(shortest, COVER_MAX)
    return yield* Effect.tryPromise({
      try: async () => {
        if (width === height) return await open(bytes).resize(side, side).jpeg({ quality: QUALITY }).bytes()
        const scaled = await open(bytes)
          .resize(Math.round((width / shortest) * side), Math.round((height / shortest) * side))
          .png({ compressionLevel: 1 })
          .bytes()
        return await open(cropPngToSquare(scaled, side)).jpeg({ quality: QUALITY }).bytes()
      },
      catch: (): CoverProblem => "unreadable",
    })
  })

export const thumbnail = (bytes: Uint8Array, side: number): Effect.Effect<Uint8Array, CoverProblem> =>
  Effect.tryPromise({
    try: () =>
      open(bytes).resize(side, side, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).bytes(),
    catch: (): CoverProblem => "unreadable",
  })

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const paeth = (a: number, b: number, c: number): number => {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/** Bun.Image can't crop. This takes the middle square of the plain 8-bit PNG it writes. */
export const cropPngToSquare = (png: Uint8Array, side: number): Uint8Array => {
  const file = Buffer.from(png.buffer, png.byteOffset, png.byteLength)
  const kept: Buffer[] = []
  const data: Buffer[] = []
  let header: Buffer | null = null
  for (let at = 8; at < file.length;) {
    const length = file.readUInt32BE(at)
    const type = file.toString("latin1", at + 4, at + 8)
    const body = file.subarray(at + 8, at + 8 + length)
    if (type === "IHDR") header = Buffer.from(body)
    else if (type === "IDAT") data.push(body)
    // The colour profile and its relatives come before the pixels.
    else if (type !== "IEND" && data.length === 0) kept.push(file.subarray(at, at + 12 + length))
    at += 12 + length
  }
  if (!header) throw new Error("not a PNG")
  const width = header.readUInt32BE(0)
  const height = header.readUInt32BE(4)
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[header[9]!]
  if (header[8] !== 8 || !channels || header[12] !== 0) throw new Error("not a plain 8-bit PNG")
  if (width < side || height < side) throw new Error("smaller than the crop")

  const stride = width * channels
  const raw = inflateSync(Buffer.concat(data))
  const left = Math.floor((width - side) / 2) * channels
  const top = Math.floor((height - side) / 2)
  const out = Buffer.alloc((side * channels + 1) * side)
  let previous = Buffer.alloc(stride)
  for (let y = 0; y < top + side; y++) {
    const start = y * (stride + 1)
    const filter = raw[start]!
    const row = raw.subarray(start + 1, start + 1 + stride)
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? row[x - channels]! : 0
      const b = previous[x]!
      const c = x >= channels ? previous[x - channels]! : 0
      const add = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : paeth(a, b, c)
      row[x] = row[x]! + add
    }
    if (y >= top) row.copy(out, (y - top) * (side * channels + 1) + 1, left, left + side * channels)
    previous = row
  }

  header.writeUInt32BE(side, 0)
  header.writeUInt32BE(side, 4)
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk("IHDR", header),
    ...kept,
    chunk("IDAT", deflateSync(out, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

const chunk = (type: string, body: Buffer): Buffer => {
  const out = Buffer.alloc(body.length + 12)
  out.writeUInt32BE(body.length, 0)
  out.write(type, 4, "latin1")
  body.copy(out, 8)
  out.writeUInt32BE(Bun.hash.crc32(out.subarray(4, 8 + body.length)), 8 + body.length)
  return out
}
