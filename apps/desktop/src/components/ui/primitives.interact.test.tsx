import { describe, expect, test } from "bun:test"
import { useState } from "react"

import { isBoundedScroller, scrollY, scrollYGrow } from "../../scroll.ts"
import { measure } from "../../theme.ts"
import { Button } from "./button.tsx"
import { Chip } from "./chip.tsx"
import { IconButton } from "./icon-button.tsx"
import { ListRow } from "./list-row.tsx"
import { ActionMenu } from "./menu.tsx"
import { Segmented } from "./segmented.tsx"
import { SidebarRow } from "./sidebar-row.tsx"
import { Toggle } from "./toggle.tsx"

const flushReact = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

const clickTestId = (
  root: {
    renderer: {
      findByTestId: (id: string) => { id: number } | null | undefined
      getElementBounds: (id: number) => number[] | { x: number; y: number; width: number; height: number } | null
      nativeSimulateMouseDown: (x: number, y: number) => void
      nativeSimulateMouseUp?: (x: number, y: number) => void
      dispatchNativeEvents: () => void
    }
  },
  testId: string,
) => {
  const node = root.renderer.findByTestId(testId)
  expect(node).toBeTruthy()
  if (!node) return
  const raw = root.renderer.getElementBounds(node.id)
  const box = Array.isArray(raw) ? { x: raw[0] ?? 0, y: raw[1] ?? 0, width: raw[2] ?? 0, height: raw[3] ?? 0 } : raw
  expect(box && box.width > 4 && box.height > 4).toBe(true)
  if (!box) return
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  root.renderer.nativeSimulateMouseDown(x, y)
  root.renderer.nativeSimulateMouseUp?.(x, y)
  root.renderer.dispatchNativeEvents()
}

describe("primitive handlers fire", () => {
  test("Button, IconButton, Chip, Toggle, Item, tabs, and sidebar invoke onClick", async () => {
    let testing: typeof import("@gpuix/react/testing")
    try {
      testing = await import("@gpuix/react/testing")
    } catch {
      return
    }
    if (!testing.hasNativeTestRenderer) return
    const { createTestRoot } = testing
    const hits: string[] = []
    const Harness = () => {
      const [on] = useState(false)
      const [tab] = useState<"a" | "b">("a")
      return (
        <div style={{ width: 480, height: 360, display: "flex", flexDirection: "column", gap: 8, padding: 16 }}>
          <Button testId="prim-button" onClick={() => hits.push("button")}>
            Save
          </Button>
          <IconButton name="play" label="Play" onClick={() => hits.push("icon")} />
          <Chip testId="prim-chip" size="sm" onClick={() => hits.push("chip")}>
            1.25×
          </Chip>
          <Toggle label="DJ library" on={on} onChange={() => hits.push("toggle")} />
          <ListRow testId="prim-row" onClick={() => hits.push("row")} />
          <SidebarRow icon="inbox" label="Inbox" onClick={() => hits.push("sidebar")} />
          <Segmented
            value={tab}
            options={[
              { id: "a", label: "Folders" },
              { id: "b", label: "Metadata" },
            ]}
            onChange={() => hits.push("tab")}
          />
          <ActionMenu
            items={[{ id: "identify", label: "Identify" }]}
            onPick={() => hits.push("menu")}
            onClose={() => undefined}
          />
        </div>
      )
    }
    const root = createTestRoot({ width: 520, height: 420 })
    root.render(<Harness />)
    root.renderer.flush()
    await flushReact()

    clickTestId(root, "prim-button")
    clickTestId(root, "Play")
    clickTestId(root, "prim-chip")
    clickTestId(root, "DJ library")
    clickTestId(root, "prim-row")
    clickTestId(root, "Inbox")
    clickTestId(root, "tab-b")
    clickTestId(root, "menu-identify")
    await flushReact()

    expect(hits).toContain("button")
    expect(hits).toContain("icon")
    expect(hits).toContain("chip")
    expect(hits).toContain("toggle")
    expect(hits).toContain("row")
    expect(hits).toContain("sidebar")
    expect(hits).toContain("tab")
    expect(hits).toContain("menu")
    root.unmount()
  })
})

describe("scroll containers stay bounded", () => {
  test("shared scroll helpers used by inspector, settings, queue, and menus", () => {
    expect(isBoundedScroller(scrollYGrow)).toBe(true)
    expect(isBoundedScroller({ ...scrollY, maxHeight: measure.queueMax })).toBe(true)
    expect(isBoundedScroller({ ...scrollY, maxHeight: measure.menuMax })).toBe(true)
    expect(isBoundedScroller({ overflowY: "scroll" })).toBe(false)
  })
})

describe("primitive source contracts", () => {
  test("positioned outer owns onClick; press-inset Motion.div passthroughs", async () => {
    for (const file of ["button.tsx", "icon-button.tsx", "chip.tsx"]) {
      const src = await Bun.file(`${import.meta.dir}/${file}`).text()
      const click = src.indexOf("onClick=")
      const motion = src.indexOf("<Motion.div")
      const pass = src.lastIndexOf("...passthrough")
      expect(src).toContain("passthrough")
      expect(src.includes("hitBox") || src.includes("expandHit")).toBe(true)
      expect(click).toBeGreaterThan(-1)
      expect(motion).toBeGreaterThan(click)
      expect(pass).toBeGreaterThan(motion)
    }
  })

  test("decorative primitives always passthrough so parents keep the hit", async () => {
    for (const file of ["txt.tsx", "icon.tsx", "cover-art.tsx", "skeleton.tsx", "tooltip.tsx"]) {
      const src = await Bun.file(`${import.meta.dir}/${file}`).text()
      expect(src).toContain("...passthrough")
    }
  })

  test("rows, tabs, toggles, and overlays paint a hitbox on the handler node", async () => {
    const hits: [string, string][] = [
      ["list-row.tsx", "fill.rowIdle"],
      ["sidebar-row.tsx", "hitBox"],
      ["toggle.tsx", "hitBox"],
      ["segmented.tsx", "hitBox"],
      ["menu.tsx", "capturePointer"],
      ["menu.tsx", "deferred"],
      ["sort-menu.tsx", "MenuSurface"],
      ["command-palette.tsx", "capturePointer"],
      ["toaster.tsx", "capturePointer"],
      ["queue-panel.tsx", "hitBox"],
    ]
    for (const [file, needle] of hits) {
      const src = await Bun.file(`${import.meta.dir}/${file}`).text()
      expect(src).toContain(needle)
    }
    const queue = await Bun.file(`${import.meta.dir}/queue-panel.tsx`).text()
    expect(queue).toContain("virtual-list")
    expect(queue).toContain("minHeight: 0")
    expect(queue).not.toContain("scrollY")
    expect(await Bun.file(`${import.meta.dir}/page.tsx`).text()).toContain("scrollYGrow")
  })
})
