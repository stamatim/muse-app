import { Effect } from "effect"
import { deflateSync } from "node:zlib"

const chunk = (type: string, body: Buffer): Buffer => {
  const out = Buffer.alloc(body.length + 12)
  out.writeUInt32BE(body.length, 0)
  out.write(type, 4, "latin1")
  body.copy(out, 8)
  out.writeUInt32BE(Bun.hash.crc32(out.subarray(4, 8 + body.length)), 8 + body.length)
  return out
}

type Paint = (x: number, y: number) => readonly [number, number, number]

/** An RGB PNG. `filterOf` picks each row's filter type, as encoders do. */
const png = (width: number, height: number, paint: Paint, filterOf: (y: number) => number = () => 0): Buffer => {
  const stride = width * 3
  const pixels = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels.set(paint(x, y), y * stride + x * 3)
  const at = (x: number, y: number) => (x < 0 || y < 0 ? 0 : pixels[y * stride + x]!)
  const out = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    const filter = filterOf(y)
    out[y * (stride + 1)] = filter
    for (let x = 0; x < stride; x++) {
      const [a, b, c] = [at(x - 3, y), at(x, y - 1), at(x - 3, y - 1)]
      const p = a + b - c
      const nearest =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c
      out[y * (stride + 1) + 1 + x] = at(x, y) - [0, a, b, (a + b) >> 1, nearest][filter]!
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(out, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

export const picture = (
  kind: "png" | "jpeg" | "progressive" | "webp" | "bands" | "filters",
  width: number,
  height: number,
): Effect.Effect<Uint8Array> => {
  if (kind === "filters")
    return Effect.sync(() =>
      png(
        width,
        height,
        (x, y) => [x * 20, y * 20, 7],
        (y) => y % 5,
      ),
    )
  const third = width / 3
  const paint: Paint =
    kind === "bands"
      ? (x) => (x < third ? [255, 0, 0] : x < 2 * third ? [0, 255, 0] : [0, 0, 255])
      : (x, y) => [x & 255, y & 255, 90]
  return Effect.promise(async () => {
    const source = png(width, height, paint)
    switch (kind) {
      case "jpeg":
        return await new Bun.Image(source).jpeg().bytes()
      case "progressive":
        return await new Bun.Image(source).jpeg({ progressive: true }).bytes()
      case "webp":
        return await new Bun.Image(source).webp().bytes()
      default:
        return source
    }
  })
}
