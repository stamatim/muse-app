import { motion as Motion } from "@gpuix/react"
import { useMemo, useState, type ReactNode } from "react"

import { a11y } from "../../a11y.ts"
import { useChromeFocus } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { capturePointer, hitBox } from "../../hit.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { applyMenuKey, interpretMenuKey, stepEnabled } from "../../menu-nav.ts"
import { overlayEnter, prefersReducedMotion } from "../../press-paint.ts"
import { color, fill, measure, motion, radius, stroke } from "../../theme.ts"
import { Divider } from "./divider.tsx"
import { Txt } from "./txt.tsx"

export type MenuItem = {
  id: string
  label: string
  enabled?: boolean
  destructive?: boolean
}

type MenuKeyEvent = { key?: string; keyChar?: string; stopPropagation?: () => void }

/** Dense enough to read, tall enough for the desktop hit floor. */
export const MENU_ROW_HEIGHT = measure.control

/**
 * Opaque popover step. `--popover` hex equals `--card`; gpuix has no alpha, so
 * `fill.raised` is the solid surface that must hide sibling chrome.
 */
export const MENU_SURFACE_FILL = fill.raised

export type MenuOverlay = {
  position?: { x: number; y: number }
  side?: "top" | "right" | "bottom" | "left"
  align?: "start" | "center" | "end"
  gap?: number
  anchor?:
    | "topLeft"
    | "topCenter"
    | "topRight"
    | "rightCenter"
    | "bottomRight"
    | "bottomCenter"
    | "bottomLeft"
    | "leftCenter"
  fit?: "switch" | "snap"
  snapMargin?: number
  priority?: number
}

export const menuRowStyle = (active: boolean, disabled = false) => ({
  ...hitBox,
  ...stackStyle({ direction: "row" as const, gap: "sm" as const, align: "center" as const }),
  height: MENU_ROW_HEIGHT,
  minHeight: MENU_ROW_HEIGHT,
  maxHeight: MENU_ROW_HEIGHT,
  flexShrink: 0,
  paddingLeft: GAP.md,
  paddingRight: GAP.md,
  backgroundColor: active ? fill.raisedHover : MENU_SURFACE_FILL,
  opacity: disabled ? motion.disabledOpacity : 1,
  cursor: "default" as const,
  hover: disabled ? undefined : { backgroundColor: fill.raisedHover },
})

/**
 * Shared popover chrome. An absolute card paints under later siblings in gpuix
 * (no z-index). `<anchored deferred>` draws after the tree and occludes hits.
 */
export function MenuSurface({
  children,
  testId,
  label,
  width = measure.menu,
  maxHeight = measure.menuMax,
  overlay,
  onKeyDown,
  onMouseDownOutside,
}: {
  children: ReactNode
  testId?: string
  label?: string
  width?: number
  maxHeight?: number
  overlay?: MenuOverlay
  onKeyDown?: (event: MenuKeyEvent) => void
  onMouseDownOutside?: () => void
}) {
  const enter = overlayEnter(prefersReducedMotion())
  return (
    <anchored
      deferred
      occlude
      priority={overlay?.priority ?? 1}
      position={overlay?.position}
      side={overlay?.side}
      align={overlay?.align}
      gap={overlay?.gap}
      anchor={overlay?.anchor}
      fit={overlay?.fit ?? "switch"}
      snapMargin={overlay?.snapMargin ?? GAP.sm}
      style={{ backgroundColor: MENU_SURFACE_FILL }}
    >
      <Motion.div initial={enter.initial} animate={enter.animate} transition={enter.transition} style={{ width }}>
        <div
          {...a11y({ role: "menu", "aria-label": label })}
          testId={testId}
          tabIndex={0}
          autoFocus
          onKeyDown={onKeyDown}
          onMouseDownOutside={onMouseDownOutside}
          style={{
            ...capturePointer,
            ...stackStyle({ direction: "column", gap: "none" }),
            width,
            maxHeight,
            overflowY: "scroll",
            minHeight: 0,
            paddingTop: GAP.xs,
            paddingBottom: GAP.xs,
            borderRadius: radius.lg,
            backgroundColor: MENU_SURFACE_FILL,
            borderWidth: stroke.hairline,
            borderColor: color.border,
          }}
        >
          {children}
        </div>
      </Motion.div>
    </anchored>
  )
}

export function MenuSeparator() {
  return (
    <div
      testId="menu-separator"
      style={{
        paddingLeft: GAP.md,
        paddingRight: GAP.md,
        paddingTop: GAP.xs,
        paddingBottom: GAP.xs,
        flexShrink: 0,
        backgroundColor: MENU_SURFACE_FILL,
      }}
    >
      <Divider />
    </div>
  )
}

export function ActionMenu({
  items,
  onPick,
  onClose,
  overlay,
}: {
  items: MenuItem[]
  onPick: (id: string) => void
  onClose: () => void
  overlay?: MenuOverlay
}) {
  const enabled = useMemo(() => items.map((item) => item.enabled !== false), [items])
  const [active, setActive] = useState(() => stepEnabled(enabled, -1, 1))

  const onMenuKey = (event: MenuKeyEvent) => {
    const command = interpretMenuKey(event.key ?? event.keyChar ?? "")
    if (!command) return
    event.stopPropagation?.()
    if (command.type === "dismiss") {
      onClose()
      return
    }
    if (command.type === "activate") {
      const item = items[active]
      if (item && item.enabled !== false) {
        onPick(item.id)
        onClose()
      }
      return
    }
    setActive((current) => applyMenuKey(enabled, current, command))
  }

  return (
    <MenuSurface testId="action-menu" label="Track actions" overlay={overlay} onKeyDown={onMenuKey} onMouseDownOutside={onClose}>
      {items.map((item, index) => (
        <MenuRow
          key={item.id}
          item={item}
          active={index === active}
          onPick={onPick}
          onClose={onClose}
          onMenuKey={onMenuKey}
        />
      ))}
    </MenuSurface>
  )
}

function MenuRow({
  item,
  active,
  onPick,
  onClose,
  onMenuKey,
}: {
  item: MenuItem
  active: boolean
  onPick: (id: string) => void
  onClose: () => void
  onMenuKey: (event: MenuKeyEvent) => void
}) {
  const chrome = useChromeFocus()
  const disabled = item.enabled === false
  return (
    <div
      {...a11y({ role: "menuitem", "aria-label": item.label })}
      testId={`menu-${item.id}`}
      tabIndex={disabled ? undefined : active ? 0 : -1}
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onClick={() => {
        if (disabled) return
        onPick(item.id)
        onClose()
      }}
      onKeyDown={onMenuKey}
      style={{
        ...menuRowStyle(active, disabled),
        ...focusBorder(chrome.ring || active),
      }}
    >
      <Txt tone={item.destructive ? "destructive" : "foreground"} size="body" truncate>
        {item.label}
      </Txt>
    </div>
  )
}
