import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { asPaintedBox } from "./scrubber.ts"

/** 0.5s mono 16-bit sine, enough for the index to call it playable. */
const wav = (freq: number): Buffer => {
  const rate = 44100
  const n = rate / 2
  const buf = Buffer.alloc(44 + n * 2)
  buf.write("RIFF", 0)
  buf.writeUInt32LE(36 + n * 2, 4)
  buf.write("WAVE", 8)
  buf.write("fmt ", 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write("data", 36)
  buf.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i += 1)
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), 44 + i * 2)
  return buf
}

const sandbox = mkdtempSync(join(tmpdir(), "muse-app-test-"))
const previousSettings = process.env.MUSE_SETTINGS_PATH

afterAll(() => {
  if (previousSettings == null) delete process.env.MUSE_SETTINGS_PATH
  else process.env.MUSE_SETTINGS_PATH = previousSettings
  rmSync(sandbox, { recursive: true, force: true })
})

describe("track table", () => {
  // Regression: a window-root onMouseDown (added for keyboard-only focus rings) swallowed every
  // press on the track rows, so clicking a row neither selected nor played it.
  test("a click on a row reaches the row and selects it", async () => {
    const testing = await import("@gpuix/react/testing")
    if (!testing.hasNativeTestRenderer) return
    const vault = join(sandbox, "vault")
    for (const room of ["inbox", "collection", "cold"]) mkdirSync(join(vault, room), { recursive: true })
    await Bun.write(join(vault, "inbox", "Artist A - Alpha.wav"), wav(440))
    const settingsPath = join(sandbox, "settings.json")
    await Bun.write(settingsPath, JSON.stringify({ vaultPath: vault }))
    process.env.MUSE_SETTINGS_PATH = settingsPath

    // Never render MuseApp against the real vault.
    const { loadAppSettings } = await import("./runtime.ts")
    expect((await loadAppSettings()).vaultPath).toBe(vault)

    const { MuseApp } = await import("./library-app.tsx")
    const root = testing.createTestRoot({ width: 1280, height: 800 })
    root.render(<MuseApp />)
    const tick = async () => {
      root.renderer.flush()
      await new Promise((resolve) => setTimeout(resolve, 50))
      root.renderer.flush()
    }
    for (let i = 0; i < 100 && !root.renderer.findByText("Alpha"); i += 1) await tick()
    const title = root.renderer.findByText("Alpha")
    expect(title).toBeTruthy()
    expect(root.renderer.findByText("No track selected")).toBeTruthy()

    const box = asPaintedBox(root.renderer.getElementBounds(title!.id))!
    root.renderer.nativeSimulateClick(box.x + box.width / 2, box.y + box.height / 2)
    for (let i = 0; i < 5; i += 1) await tick()

    // Selected: the inspector left its empty state and shows the track's tag editor.
    expect(root.renderer.findByText("No track selected")).toBeUndefined()
    expect(root.renderer.findByText("Save tags")).toBeTruthy()
    root.unmount()
  }, 30000)
})
