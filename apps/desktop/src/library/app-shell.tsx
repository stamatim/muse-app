import type { ReactNode } from "react"

import { Divider } from "../components/ui/divider.tsx"
import { ResizeHandle } from "../components/ui/resize-handle.tsx"
import { capturePointer } from "../hit.ts"
import { color, fill } from "../theme.ts"
import { LibrarySidebar, type RoomCounts } from "./sidebar.tsx"
import type { TrackRecord } from "@muse/domain"
import type { View } from "./types.ts"

type PointerEvent = {
  x?: number
  pressedButton?: number
}

type KeyEvent = {
  key?: string
  keyChar?: string
  modifiers?: { shift?: boolean; cmd?: boolean; ctrl?: boolean; alt?: boolean }
}

export function AppShell({
  sidebarWidth,
  view,
  counts,
  selected,
  selectedPath,
  onGo,
  onSidebarDragStart,
  onSidebarStep,
  onMouseMove,
  onMouseUp,
  onKeyDown,
  children,
  overlays,
}: {
  sidebarWidth: number
  view: View
  counts: RoomCounts
  selected: TrackRecord | null
  selectedPath: string | null
  onGo: (next: View, stayPath: string | null) => void
  onSidebarDragStart: (x: number) => void
  onSidebarStep: (deltaX: number) => void
  onMouseMove: (event: PointerEvent) => void
  onMouseUp: () => void
  onKeyDown: (event: KeyEvent) => void
  children: ReactNode
  overlays?: ReactNode
}) {
  return (
    <div
      onMouseMove={(event) => {
        if (event.x == null) return
        onMouseMove(event)
      }}
      onMouseUp={() => {
        // Pointer vs keyboard focus is decided here and in onKeyDown. Not onMouseDown: a root
        // mouse-down handler in gpuix swallows presses meant for rows in the virtual list.
        onMouseUp()
      }}
      onKeyDown={onKeyDown}
      style={{
        display: "flex",
        flexDirection: "row",
        height: "100%",
        position: "relative",
        backgroundColor: color.background,
        selectionColor: fill.selection,
      }}
      tabIndex={0}
      autoFocus
    >
      <LibrarySidebar
        width={sidebarWidth}
        view={view}
        counts={counts}
        selected={selected}
        selectedPath={selectedPath}
        onGo={onGo}
      />
      <Divider orientation="vertical" />
      <ResizeHandle
        label="Resize sidebar"
        onDragStart={onSidebarDragStart}
        onStep={onSidebarStep}
      />
      <div style={{ flexGrow: 1, minWidth: 0, height: "100%", display: "flex", flexDirection: "column" }}>
        {children}
      </div>
      {overlays}
    </div>
  )
}

export function PointerCapture({
  active,
  onMouseMove,
  onMouseUp,
}: {
  active: boolean
  onMouseMove: (event: PointerEvent) => void
  onMouseUp: () => void
}) {
  if (!active) return null
  return (
    <div
      testId="seek-capture"
      style={{
        ...capturePointer,
        position: "absolute",
        left: 0,
        top: 0,
        width: "100%",
        height: "100%",
        cursor: "default",
      }}
      onMouseMove={(event) => {
        if (event.x == null) return
        onMouseMove(event)
      }}
      onMouseUp={onMouseUp}
    />
  )
}
