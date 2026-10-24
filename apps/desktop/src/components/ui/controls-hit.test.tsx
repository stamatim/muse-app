import { describe, expect, test } from "bun:test"
import { createContext, useContext, type ReactNode } from "react"
import type { TrackRecord } from "@muse/domain"

import { color } from "../../theme.ts"
import { pushToast } from "../../toast-queue.ts"
import { Button } from "./button.tsx"
import { CommandPalette } from "./command-palette.tsx"
import { CoverArt } from "./cover-art.tsx"
import { IconButton } from "./icon-button.tsx"
import { ActionMenu } from "./menu.tsx"
import { QualityBadge } from "./quality-badge.tsx"
import { QueuePanel } from "./queue-panel.tsx"
import { ResizeHandle } from "./resize-handle.tsx"
import { SeekBar } from "./seek-bar.tsx"
import { Segmented } from "./segmented.tsx"
import { SidebarRow } from "./sidebar-row.tsx"
import { SortMenu } from "./sort-menu.tsx"
import { Toaster } from "./toaster.tsx"
import { Toggle } from "./toggle.tsx"
import { asPaintedBox } from "../../scrubber.ts"

/**
 * gpuix: an element that paints a fill blocks hits to everything behind it,
 * including its own clickable parent, unless it sets `pointerEvents: "none"`.
 * A painted press layer or a cover inside a click target silently kills the
 * control. Click the middle of every control and expect its handler to run.
 */
const settle = async (root: { renderer: { flush: () => void } }) => {
  for (let i = 0; i < 3; i++) {
    root.renderer.flush()
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

const clickCenter = async (
  testing: typeof import("@gpuix/react/testing"),
  node: ReactNode,
  testId: string,
  how: "click" | "down" = "click",
): Promise<boolean> => {
  const root = testing.createTestRoot({ width: 900, height: 600 })
  let hit = false
  const mark = () => {
    hit = true
  }
  root.render(
    <div style={{ width: 900, height: 600, display: "flex", flexDirection: "column", alignItems: "flex-start", position: "relative" }}>
      <HitContext.Provider value={mark}>{node}</HitContext.Provider>
    </div>,
  )
  await settle(root)
  const element = root.renderer.findByTestId(testId)
  expect(element).toBeTruthy()
  const box = asPaintedBox(root.renderer.getElementBounds(element!.id))!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  if (how === "down") root.renderer.nativeSimulateMouseDown(x, y)
  else root.renderer.nativeSimulateClick(x, y)
  await settle(root)
  root.unmount()
  return hit
}

const HitContext = createContext<() => void>(() => undefined)
const useHit = () => useContext(HitContext)

const track = {
  path: "/v/inbox/a.wav",
  title: "Alpha",
  artist: "Artist",
  playable: true,
} as unknown as TrackRecord

function Fixtures({ name }: { name: string }) {
  const hit = useHit()
  switch (name) {
    case "button-default":
      return <Button testId="t" onClick={hit}>Identify</Button>
    case "button-outline":
      return <Button testId="t" variant="outline" onClick={hit}>Rebuild</Button>
    case "button-destructive":
      return <Button testId="t" variant="destructive" onClick={hit}>Move to Trash</Button>
    case "button-ghost":
      return <Button testId="t" variant="ghost" onClick={hit}>Cancel</Button>
    case "icon-accent":
      return <IconButton name="play" label="t" tone="accent" size="lg" onClick={hit} />
    case "icon-active":
      return <IconButton name="shuffle" label="t" tone="active" onClick={hit} />
    case "icon-ghost":
      return <IconButton name="more" label="t" onClick={hit} />
    case "toggle":
      return <Toggle label="t" on={false} onChange={hit} />
    case "sidebar":
      return <div testId="t"><SidebarRow icon="inbox" label="Inbox" count={3} active onClick={hit} /></div>
    case "segmented":
      return (
        <Segmented
          value="a"
          options={[
            { id: "a", label: "Folders" },
            { id: "t", label: "Metadata" },
          ]}
          onChange={hit}
        />
      )
    case "cover-in-row":
      return (
        <div testId="t" onClick={hit} style={{ display: "flex", flexDirection: "row", gap: 8 }}>
          <CoverArt src={null} size={36} />
          <CoverArt src={null} size={36} loading />
          <QualityBadge label="16-bit 44.1kHz" />
        </div>
      )
    case "sort-trigger":
      return <SortMenu sortBy="artist" sortDir="asc" open={false} onOpenChange={hit} onSortBy={() => undefined} onSortDir={() => undefined} />
    case "sort-item":
      // The panel hangs off the trigger's right edge, so give it room on the left.
      return (
        <div style={{ paddingLeft: 300 }}>
          <SortMenu sortBy="artist" sortDir="asc" open onOpenChange={() => undefined} onSortBy={hit} onSortDir={() => undefined} />
        </div>
      )
    case "menu-item":
      return <ActionMenu items={[{ id: "t", label: "Play next" }]} onPick={hit} onClose={() => undefined} />
    case "queue-jump":
    case "queue-remove":
      return (
        <div style={{ width: 400 }}>
          <QueuePanel
            now={track}
            upcoming={["/v/inbox/b.wav"]}
            lookup={() => track}
            onPlayIndex={name === "queue-jump" ? hit : undefined}
            onMove={() => undefined}
            onRemove={name === "queue-remove" ? hit : () => undefined}
            onClear={() => undefined}
          />
        </div>
      )
    case "toast-action":
    case "toast-close":
      return (
        <Toaster
          toasts={pushToast([], { kind: "success", title: "Moved", action: { label: "Undo", id: "undo-1" } })}
          onChange={name === "toast-close" ? hit : () => undefined}
          onAction={name === "toast-action" ? hit : () => undefined}
        />
      )
    case "palette-item":
      return (
        <CommandPalette
          commands={[{ id: "t", group: "Go", title: "Inbox" }]}
          onRun={hit}
          onClose={() => undefined}
        />
      )
    case "seek":
      return (
        <div style={{ width: 600, height: 64, display: "flex", flexDirection: "row", alignItems: "center" }}>
          <SeekBar progress={0.4} duration={100} positionSecs={40} disabled={false} onSeek={hit} />
        </div>
      )
    case "resize":
      return (
        <div style={{ position: "relative", width: 200, height: 300 }}>
          <ResizeHandle label="t" onDragStart={hit} />
        </div>
      )
    default:
      return null
  }
}

const cases: [name: string, testId: string, how?: "click" | "down"][] = [
  ["button-default", "t"],
  ["button-outline", "t"],
  ["button-destructive", "t"],
  ["button-ghost", "t"],
  ["icon-accent", "t"],
  ["icon-active", "t"],
  ["icon-ghost", "t"],
  ["toggle", "t"],
  ["sidebar", "t"],
  ["segmented", "tab-t"],
  ["cover-in-row", "t"],
  ["sort-trigger", "sort-menu"],
  ["sort-item", "sort-Title"],
  ["menu-item", "menu-t"],
  ["queue-jump", "queue-item-0"],
  ["queue-remove", "Remove 1"],
  ["toast-action", "toast-action-undo-1"],
  ["toast-close", "Dismiss notification"],
  ["palette-item", "palette-t"],
  ["seek", "seek-track", "down"],
  ["resize", "t", "down"],
]

describe("focus ring is keyboard-only", () => {
  test("navigation keys count as keyboard; Space and chords do not", async () => {
    const { isNavigationKey } = await import("../../chrome-focus.ts")
    expect(isNavigationKey("tab")).toBe(true)
    expect(isNavigationKey("Down")).toBe(true)
    expect(isNavigationKey("enter")).toBe(true)
    expect(isNavigationKey("space")).toBe(false)
    expect(isNavigationKey("k", { cmd: true })).toBe(false)
    expect(isNavigationKey("right", { cmd: true })).toBe(false)
  })

  // The gpuix test renderer never fires onFocus, so the probe calls the hook's handler itself.
  test("a focused control paints its ring after keyboard input, never after a click", async () => {
    const testing = await import("@gpuix/react/testing")
    if (!testing.hasNativeTestRenderer) return
    const { setFocusModality, useChromeFocus } = await import("../../chrome-focus.ts")
    const { focusBorder } = await import("../../focus-style.ts")
    let chrome: ReturnType<typeof useChromeFocus> | null = null
    function Probe() {
      chrome = useChromeFocus()
      return <div testId="probe" style={{ width: 80, height: 36, ...focusBorder(chrome.ring) }} />
    }
    const root = testing.createTestRoot({ width: 200, height: 100 })
    root.render(<Probe />)
    await settle(root)
    const ring = () => root.renderer.findByTestId("probe")!.style.borderColor
    setFocusModality("pointer")
    chrome!.onFocus()
    await settle(root)
    expect(ring()).toBe("transparent")
    setFocusModality("keyboard")
    await settle(root)
    expect(ring()).toBe(color.ring)
    setFocusModality("pointer")
    await settle(root)
    expect(ring()).toBe("transparent")
    chrome!.onBlur()
    root.unmount()
  })
})

describe("resize handle has a keyboard path", () => {
  test("Left / Right step the edge without a drag", async () => {
    const testing = await import("@gpuix/react/testing")
    if (!testing.hasNativeTestRenderer) return
    const { RESIZE_KEY_STEP } = await import("./resize-handle.tsx")
    const steps: number[] = []
    const root = testing.createTestRoot({ width: 200, height: 300 })
    root.render(
      <div style={{ position: "relative", width: 200, height: 300 }}>
        <ResizeHandle label="t" onDragStart={() => undefined} onStep={(delta) => steps.push(delta)} />
      </div>,
    )
    await settle(root)
    const handle = root.renderer.findByTestId("t")!
    root.renderer.nativeSimulateKeystrokes(handle.id, "left right")
    await settle(root)
    root.unmount()
    expect(steps).toEqual([-RESIZE_KEY_STEP, RESIZE_KEY_STEP])
  })
})

describe("every control receives its click", () => {
  for (const [name, testId, how] of cases) {
    test(name, async () => {
      const testing = await import("@gpuix/react/testing")
      if (!testing.hasNativeTestRenderer) return
      expect(await clickCenter(testing, <Fixtures name={name} />, testId, how)).toBe(true)
    })
  }
})
