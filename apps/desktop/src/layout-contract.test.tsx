import { describe, expect, test } from "bun:test"

import { measure, type } from "./theme.ts"

describe("control layout contract", () => {
  test("form controls are 40px / 14px; toolbar chips stay 32px", () => {
    expect(measure.control).toBe(40)
    expect(measure.controlSm).toBe(32)
    expect(type.size.bodyLg).toBe(14)
    expect(measure.waveformHit).toBe(44)
  })

  test("gpuix native layout measurement when the test renderer exists", async () => {
    let testing: typeof import("@gpuix/react/testing")
    try {
      testing = await import("@gpuix/react/testing")
    } catch {
      return
    }
    if (!testing.hasNativeTestRenderer) return
    const { createTestRoot } = testing
    const { Button } = await import("./components/ui/button.tsx")
    const { SortChip } = await import("./components/ui/sort-chip.tsx")
    const root = createTestRoot({ width: 640, height: 200 })
    root.render(
      <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 16 }}>
        <div style={{ display: "flex", flexDirection: "row", height: 32 }}>
          <SortChip label="Artist" active dir="asc" onClick={() => undefined} />
          <SortChip label="Title" active={false} dir="asc" onClick={() => undefined} />
        </div>
        <Button testId="save-tags">Save tags</Button>
      </div>,
    )
    root.renderer.flush()
    const artist = root.renderer.findByTestId("sort-Artist")
    const title = root.renderer.findByTestId("sort-Title")
    const save = root.renderer.findByTestId("save-tags")
    expect(artist && title && save).toBeTruthy()
    if (artist && title) {
      const a = root.renderer.getElementBounds(artist.id)
      const b = root.renderer.getElementBounds(title.id)
      expect(a?.[3]).toBe(b?.[3])
      expect(a?.[3]).toBe(32)
    }
    if (save) {
      const bounds = root.renderer.getElementBounds(save.id)
      if (bounds) expect(bounds[3]).toBe(40)
    }
    root.unmount()
  })
})
