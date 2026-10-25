import { useRef, useState } from "react"
import type { AppSettings } from "@muse/domain"

import {
  applyResize,
  INSPECTOR_MAX,
  INSPECTOR_MIN,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
} from "../pane-resize.ts"
import { measure } from "../theme.ts"

export function usePaneLayout(args: {
  settingsRef: { current: AppSettings }
  persistSettings: (next: AppSettings) => Promise<void>
  sidebarMax: number
}) {
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [sidebarWidth, setSidebarWidth] = useState<number>(measure.sidebar)
  const [inspectorWidth, setInspectorWidth] = useState<number>(measure.inspector)
  const [resizing, setResizing] = useState(false)
  const resizeDrag = useRef<{ kind: "sidebar" | "inspector"; startX: number; startW: number } | null>(null)
  const sidebarWidthRef = useRef(sidebarWidth)
  const inspectorWidthRef = useRef(inspectorWidth)
  sidebarWidthRef.current = sidebarWidth
  inspectorWidthRef.current = inspectorWidth

  const persistWidths = (nextSidebar: number, nextInspector: number) => {
    void args.persistSettings({
      ...args.settingsRef.current,
      sidebarWidth: nextSidebar,
      inspectorWidth: nextInspector,
    })
  }

  const beginResize = (kind: "sidebar" | "inspector", x: number) => {
    resizeDrag.current = {
      kind,
      startX: x,
      startW: kind === "sidebar" ? Math.min(sidebarWidthRef.current, args.sidebarMax) : inspectorWidthRef.current,
    }
    setResizing(true)
  }

  const moveResize = (x: number) => {
    const drag = resizeDrag.current
    if (!drag) return
    const next = applyResize(
      drag.startW,
      x - drag.startX,
      drag.kind === "sidebar" ? SIDEBAR_MIN : INSPECTOR_MIN,
      drag.kind === "sidebar" ? args.sidebarMax : INSPECTOR_MAX,
      drag.kind === "inspector",
    )
    if (drag.kind === "sidebar") setSidebarWidth(next)
    else setInspectorWidth(next)
  }

  const endResize = () => {
    if (!resizeDrag.current) return
    resizeDrag.current = null
    setResizing(false)
    persistWidths(sidebarWidthRef.current, inspectorWidthRef.current)
  }

  /** Keyboard resize: one discrete step, persisted at once like a drag's mouse-up. */
  const stepResize = (kind: "sidebar" | "inspector", deltaX: number) => {
    const sidebar =
      kind === "sidebar"
        ? applyResize(Math.min(sidebarWidthRef.current, args.sidebarMax), deltaX, SIDEBAR_MIN, args.sidebarMax)
        : sidebarWidthRef.current
    const inspector =
      kind === "inspector"
        ? applyResize(inspectorWidthRef.current, deltaX, INSPECTOR_MIN, INSPECTOR_MAX, true)
        : inspectorWidthRef.current
    setSidebarWidth(sidebar)
    setInspectorWidth(inspector)
    persistWidths(sidebar, inspector)
  }

  return {
    inspectorOpen,
    setInspectorOpen,
    sidebarWidth,
    setSidebarWidth,
    inspectorWidth,
    setInspectorWidth,
    resizing,
    resizeDrag,
    sidebarWidthRef,
    inspectorWidthRef,
    beginResize,
    moveResize,
    endResize,
    stepResize,
  }
}
