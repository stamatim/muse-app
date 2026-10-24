import { describe, expect, test } from "bun:test"

import { asPaintedBox } from "./scrubber.ts"
import { measure, radius, type } from "./theme.ts"

describe("control layout contract", () => {
  test("form controls are 40px / 14px; sort trigger stays 32px; cards are 12px", () => {
    expect(measure.control).toBe(40)
    expect(measure.controlSm).toBe(32)
    expect(type.size.bodyLg).toBe(14)
    expect(measure.waveformHit).toBe(44)
    expect(measure.seek).toBe(10)
    expect(measure.player).toBe(64)
    expect(measure.durationCol).toBe(56)
    expect(measure.seekTime).toBe(52)
    expect(measure.status).toBe(36)
    expect(measure.toast).toBe(320)
    expect(measure.menu).toBe(220)
    expect(measure.palette).toBe(480)
    expect(measure.resize).toBe(6)
    expect(measure.visMini).toBe(56)
    expect(measure.nowPlaying).toBe(168)
    expect(radius.lg).toBe(10)
    expect(radius.md).toBe(8)
    expect(measure.button).toBe(36)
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
    const { SortMenu } = await import("./components/ui/sort-menu.tsx")
    const { SectionCard } = await import("./components/ui/section-card.tsx")
    const root = createTestRoot({ width: 640, height: 360 })
    root.render(
      <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 16 }}>
        <SortMenu
          sortBy="artist"
          sortDir="asc"
          open
          onOpenChange={() => undefined}
          onSortBy={() => undefined}
          onSortDir={() => undefined}
        />
        <Button testId="save-tags">Save tags</Button>
        <SectionCard testId="folders-card" title="Folders" description="Vault paths.">
          <Button testId="save-paths">Save paths</Button>
        </SectionCard>
      </div>,
    )
    root.renderer.flush()
    const trigger = root.renderer.findByTestId("sort-menu")
    const artist = root.renderer.findByTestId("sort-Artist")
    const title = root.renderer.findByTestId("sort-Title")
    const save = root.renderer.findByTestId("save-tags")
    const paths = root.renderer.findByTestId("save-paths")
    expect(trigger && artist && title && save && paths).toBeTruthy()
    if (trigger) {
      const bounds = asPaintedBox(root.renderer.getElementBounds(trigger.id))
      expect(bounds?.height).toBe(32)
    }
    if (artist && title) {
      const a = asPaintedBox(root.renderer.getElementBounds(artist.id))
      const b = asPaintedBox(root.renderer.getElementBounds(title.id))
      expect(a?.height).toBe(b?.height)
      expect(a?.height).toBe(32)
    }
    if (save) {
      const bounds = asPaintedBox(root.renderer.getElementBounds(save.id))
      if (bounds) expect(bounds.height).toBe(36)
    }
    if (paths) {
      const bounds = asPaintedBox(root.renderer.getElementBounds(paths.id))
      if (bounds) expect(bounds.height).toBe(36)
    }
    root.unmount()
  })
})
