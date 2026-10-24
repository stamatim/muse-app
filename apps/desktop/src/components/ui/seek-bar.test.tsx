import { describe, expect, test } from "bun:test"

import { color, measure } from "../../theme.ts"
import { asPaintedBox, ratioFromPointer } from "../../scrubber.ts"
import { SeekBar } from "./seek-bar.tsx"

const flushReact = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe("seek bar painted bounds", () => {
  test("pointer x maps from the track's painted box across sidebar and inspector layouts", async () => {
    const testing = await import("@gpuix/react/testing")
    if (!testing.hasNativeTestRenderer) return
    const { createTestRoot } = testing

    const measureLayout = (sidebar: boolean, inspector: boolean) => {
      const root = createTestRoot({ width: 1280, height: 200 })
      const seeks: number[] = []
      const move = { current: null as ((x: number) => void) | null }
      const up = { current: null as (() => void) | null }
      root.render(
        <div
          style={{ width: "100%", height: 200, display: "flex", flexDirection: "row" }}
          onMouseMove={(event) => {
            if (event.x != null) move.current?.(event.x)
          }}
          onMouseUp={() => up.current?.()}
        >
          {sidebar ? (
            <div testId="sidebar" style={{ width: measure.sidebar, height: 80, flexShrink: 0 }} />
          ) : null}
          <div style={{ flexGrow: 1, minWidth: 0, height: 200, display: "flex", flexDirection: "column" }}>
            <div style={{ flexGrow: 1, minHeight: 0, display: "flex", flexDirection: "row" }}>
              <div style={{ flexGrow: 1, minWidth: 0 }} />
              {inspector ? (
                <div testId="inspector" style={{ width: measure.inspector, height: 40, flexShrink: 0 }} />
              ) : null}
            </div>
            <div style={{ height: 64, display: "flex", flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 16 }}>
              <SeekBar
                progress={0}
                duration={100}
                positionSecs={0}
                disabled={false}
                onSeek={(ratio) => seeks.push(ratio)}
                onScrubDrag={(handler, finish) => {
                  move.current = handler
                  up.current = finish
                }}
              />
            </div>
          </div>
        </div>,
      )
      root.renderer.flush()
      const track = root.renderer.findByTestId("seek-track")
      expect(track).toBeTruthy()
      const box = track ? asPaintedBox(root.renderer.getElementBounds(track.id)) : null
      expect(box && box.width > 80).toBe(true)
      return { root, seeks, move, up, box: { left: box!.x, width: box!.width }, y: box!.y + box!.height / 2 }
    }

    const click = async (layout: ReturnType<typeof measureLayout>, ratio: number) => {
      const x = layout.box.left + layout.box.width * ratio
      expect(ratioFromPointer(x, layout.box)).toBeCloseTo(ratio, 5)
      layout.root.renderer.nativeSimulateMouseDown(x, layout.y)
      layout.root.renderer.dispatchNativeEvents()
      await flushReact()
    }

    // One live root at a time: the native test window only hit-tests the newest one.
    const a = measureLayout(true, false)
    await click(a, 0.25)
    expect(a.seeks.at(-1) ?? -1).toBeCloseTo(0.25, 1)
    const mid = a.box.left + a.box.width * 0.6
    a.root.renderer.nativeSimulateMouseDown(a.box.left + a.box.width * 0.2, a.y)
    a.root.renderer.dispatchNativeEvents()
    await flushReact()
    a.move.current?.(mid)
    a.up.current?.()
    expect(ratioFromPointer(mid, a.box)).toBeCloseTo(0.6, 5)
    expect(a.seeks.at(-1) ?? -1).toBeCloseTo(0.6, 1)
    a.root.unmount()

    const b = measureLayout(true, true)
    b.root.unmount()

    const c = measureLayout(false, false)
    await click(c, 0.75)
    expect(c.seeks.at(-1) ?? -1).toBeCloseTo(0.75, 1)
    c.root.unmount()

    expect(Math.abs(a.box.left - b.box.left)).toBeLessThan(2)
    expect(Math.abs(a.box.width - b.box.width)).toBeLessThan(2)
    expect(c.box.left).toBeLessThan(a.box.left - 100)
  })

  test("captures a solid-bar frame for the PR when the GPU renderer can paint", async () => {
    let testing: typeof import("@gpuix/react/testing")
    try {
      testing = await import("@gpuix/react/testing")
    } catch {
      return
    }
    if (!testing.hasNativeTestRenderer) return
    const { createTestRoot } = testing
    const root = createTestRoot({ width: 720, height: 120 })
    root.render(
      <div style={{ width: 720, height: 120, backgroundColor: color.canvas, paddingLeft: 24, paddingRight: 24, display: "flex", alignItems: "center" }}>
        <SeekBar progress={0.25} duration={80} positionSecs={20} disabled={false} onSeek={() => undefined} />
      </div>,
    )
    root.renderer.flush()
    const track = root.renderer.findByTestId("seek-track")
    if (track) {
      const box = asPaintedBox(root.renderer.getElementBounds(track.id))
      if (box) {
        root.renderer.nativeSimulateMouseMove(box.x + box.width * 0.4, box.y + box.height / 2)
        root.renderer.dispatchNativeEvents()
        await flushReact()
        root.renderer.flush()
      }
    }
    try {
      root.renderer.captureScreenshot("/opt/cursor/artifacts/screenshots/seek-bar-hover.png")
    } catch {
      // Headless GPU capture is optional evidence, not a correctness gate.
    }
    root.unmount()
  })

  test("every point on the track seeks, with or without a waveform", async () => {
    const testing = await import("@gpuix/react/testing")
    if (!testing.hasNativeTestRenderer) return
    const peaks = Array.from({ length: 256 }, (_, i) => 0.2 + 0.8 * Math.abs(Math.sin(i / 5)))
    for (const withPeaks of [false, true]) {
      const root = testing.createTestRoot({ width: 800, height: 100 })
      const seeks: number[] = []
      root.render(
        <div style={{ width: 800, height: 100, display: "flex", flexDirection: "row", alignItems: "center" }}>
          <SeekBar
            progress={0.4}
            duration={100}
            positionSecs={40}
            disabled={false}
            peaks={withPeaks ? peaks : null}
            onSeek={(ratio) => seeks.push(ratio)}
          />
        </div>,
      )
      for (let i = 0; i < 3; i++) {
        root.renderer.flush()
        await flushReact()
      }
      const box = asPaintedBox(root.renderer.getElementBounds(root.renderer.findByTestId("seek-track")!.id))!
      let missed = 0
      for (let x = box.x + 1; x < box.x + box.width - 1; x += 7) {
        for (const dy of [-16, 0, 16]) {
          const before = seeks.length
          root.renderer.nativeSimulateMouseDown(x, box.y + box.height / 2 + dy)
          root.renderer.nativeSimulateMouseUp(x, box.y + box.height / 2 + dy)
          if (seeks.length === before) missed += 1
        }
      }
      expect(missed).toBe(0)
      root.unmount()
    }
  })

  test("drag follows the held pointer and survives re-renders; a buttonless move ends it", async () => {
    const testing = await import("@gpuix/react/testing")
    if (!testing.hasNativeTestRenderer) return
    const root = testing.createTestRoot({ width: 800, height: 100 })
    const seeks: number[] = []
    const scrub = { move: null as ((x: number) => void) | null }
    const render = (positionSecs: number) =>
      root.render(
        <div style={{ width: 800, height: 100, display: "flex", flexDirection: "row", alignItems: "center" }}>
          <SeekBar
            progress={positionSecs / 100}
            duration={100}
            positionSecs={positionSecs}
            disabled={false}
            onSeek={(ratio) => seeks.push(ratio)}
            // A fresh callback each render, like the app passes.
            onScrubDrag={(handler) => {
              scrub.move = handler
            }}
          />
        </div>,
      )
    render(10)
    for (let i = 0; i < 3; i++) {
      root.renderer.flush()
      await flushReact()
    }
    const box = asPaintedBox(root.renderer.getElementBounds(root.renderer.findByTestId("seek-track")!.id))!
    const y = box.y + box.height / 2
    const at = (ratio: number) => box.x + box.width * ratio
    root.renderer.nativeSimulateMouseDown(at(0.2), y)
    await flushReact()
    render(20) // playback tick mid-drag
    root.renderer.flush()
    await flushReact()
    expect(scrub.move).not.toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 60))
    root.renderer.nativeSimulateMouseMove(at(0.7), y, 0)
    await flushReact()
    expect(seeks.at(-1) ?? -1).toBeCloseTo(0.7, 1)
    root.renderer.nativeSimulateMouseMove(at(0.9), y)
    await flushReact()
    expect(scrub.move).toBeNull()
    const settled = seeks.length
    root.renderer.nativeSimulateMouseMove(at(0.3), y)
    await flushReact()
    expect(seeks.length).toBe(settled)
    root.unmount()
  })
})
