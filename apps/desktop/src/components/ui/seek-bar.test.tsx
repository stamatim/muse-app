import { describe, expect, test } from "bun:test"

import { color, measure } from "../../theme.ts"
import { ratioFromPointer } from "../../scrubber.ts"
import { SeekBar } from "./seek-bar.tsx"

const flushReact = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe("seek bar painted bounds", () => {
  test("pointer x maps from the track's painted box across sidebar and inspector layouts", async () => {
    let testing: typeof import("@gpuix/react/testing")
    try {
      testing = await import("@gpuix/react/testing")
    } catch {
      return
    }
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
      const box = track ? root.renderer.getElementBounds(track.id) : null
      expect(box && box[2] > 80).toBe(true)
      return { root, seeks, move, up, box: { left: box![0], width: box![2] }, y: box![1] + box![3] / 2 }
    }

    const a = measureLayout(true, false)
    const b = measureLayout(true, true)
    const c = measureLayout(false, false)

    expect(Math.abs(a.box.left - b.box.left)).toBeLessThan(2)
    expect(Math.abs(a.box.width - b.box.width)).toBeLessThan(2)
    expect(c.box.left).toBeLessThan(a.box.left - 100)

    const click = (layout: typeof a, ratio: number) => {
      const x = layout.box.left + layout.box.width * ratio
      expect(ratioFromPointer(x, layout.box)).toBeCloseTo(ratio, 5)
      layout.root.renderer.nativeSimulateMouseDown(x, layout.y)
      layout.root.renderer.dispatchNativeEvents()
    }

    click(a, 0.25)
    await flushReact()
    expect(a.seeks.at(-1) ?? -1).toBeCloseTo(0.25, 1)

    click(c, 0.75)
    await flushReact()
    expect(c.seeks.at(-1) ?? -1).toBeCloseTo(0.75, 1)

    const mid = a.box.left + a.box.width * 0.6
    a.root.renderer.nativeSimulateMouseDown(a.box.left + a.box.width * 0.2, a.y)
    a.root.renderer.dispatchNativeEvents()
    await flushReact()
    a.move.current?.(mid)
    a.up.current?.()
    expect(ratioFromPointer(mid, a.box)).toBeCloseTo(0.6, 5)
    expect(a.seeks.at(-1) ?? -1).toBeCloseTo(0.6, 1)

    a.root.unmount()
    b.root.unmount()
    c.root.unmount()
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
      <div style={{ width: 720, height: 120, backgroundColor: "#0A0A0A", paddingLeft: 24, paddingRight: 24, display: "flex", alignItems: "center" }}>
        <SeekBar progress={0.25} duration={80} positionSecs={20} disabled={false} onSeek={() => undefined} />
      </div>,
    )
    root.renderer.flush()
    const track = root.renderer.findByTestId("seek-track")
    if (track) {
      const box = root.renderer.getElementBounds(track.id)
      if (box) {
        root.renderer.nativeSimulateMouseMove(box[0] + box[2] * 0.4, box[1] + box[3] / 2)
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
})
