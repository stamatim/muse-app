import { useState } from "react"
import type { TrackSort } from "@muse/domain"
import { motion as Motion } from "@gpuix/react"

import { a11y, isActivateKey } from "../../a11y.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { capturePointer, hitBox } from "../../hit.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { overlayEnter, prefersReducedMotion } from "../../press-paint.ts"
import { color, fill, measure, radius, stroke } from "../../theme.ts"
import { Divider } from "./divider.tsx"
import { Icon } from "./icon.tsx"
import { Txt } from "./txt.tsx"

export const SORT_CHECK_SLOT = 16
export const SORT_MENU_WIDTH = 220

export const SORT_KEYS: { id: TrackSort; label: string }[] = [
  { id: "title", label: "Title" },
  { id: "artist", label: "Artist" },
  { id: "album", label: "Album" },
  { id: "duration", label: "Time" },
  { id: "format", label: "Format" },
  { id: "sampleRate", label: "Rate" },
  { id: "source", label: "Source" },
]

const DIRS: { id: "asc" | "desc"; label: string }[] = [
  { id: "asc", label: "Ascending" },
  { id: "desc", label: "Descending" },
]

/** Apple Music Songs sort: one quiet trigger, a check-mark menu for key and direction. */
export function SortMenu({
  sortBy,
  sortDir,
  open,
  onOpenChange,
  onSortBy,
  onSortDir,
}: {
  sortBy: TrackSort
  sortDir: "asc" | "desc"
  open: boolean
  onOpenChange: (open: boolean) => void
  onSortBy: (value: TrackSort) => void
  onSortDir: (value: "asc" | "desc") => void
}) {
  const [focused, setFocused] = useState(false)
  const enter = overlayEnter(prefersReducedMotion())
  return (
    <div
      onMouseDownOutside={() => {
        if (open) onOpenChange(false)
      }}
      style={{
        flexShrink: 0,
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
      }}
    >
      <div
        {...a11y({ role: "button", "aria-label": "Sort", "aria-expanded": open })}
        testId="sort-menu"
        tabIndex={0}
        onFocus={() => {
          setFocused(true)
          setChromeFocused(true)
        }}
        onBlur={() => {
          setFocused(false)
          setChromeFocused(false)
        }}
        onKeyDown={(event) => {
          const key = (event.key ?? event.keyChar ?? "").toLowerCase()
          if (isActivateKey(key)) onOpenChange(!open)
          if (key === "escape") onOpenChange(false)
        }}
        onClick={() => onOpenChange(!open)}
        style={{
          ...stackStyle({ direction: "row", gap: "xs", align: "center" }),
          height: measure.controlSm,
          minHeight: measure.controlSm,
          maxHeight: measure.controlSm,
          flexShrink: 0,
          paddingLeft: GAP.md,
          paddingRight: GAP.sm,
          borderRadius: radius.md,
          ...hitBox,
          backgroundColor: open ? color.secondary : color.background,
          overflow: "hidden",
          cursor: "default",
          ...focusBorder(focused || open),
          hover: { backgroundColor: color.accent },
        }}
      >
        <Txt tone={open ? "foreground" : "muted"} size="caption" weight="medium" style={{ whiteSpace: "nowrap" }}>
          Sort
        </Txt>
        <Icon name="chevronDown" color={open ? color.foreground : color.mutedForeground} size={14} />
      </div>
      {open ? (
        <Motion.div
          initial={enter.initial}
          animate={enter.animate}
          transition={enter.transition}
          style={{
            position: "absolute",
            top: measure.controlSm + GAP.xs,
            right: 0,
            width: SORT_MENU_WIDTH,
          }}
        >
          <div
            {...a11y({ role: "menu", "aria-label": "Sort tracks" })}
            testId="sort-menu-panel"
            style={{
              ...capturePointer,
              paddingTop: GAP.xs,
              paddingBottom: GAP.xs,
              borderRadius: radius.lg,
              backgroundColor: fill.raised,
              borderWidth: stroke.hairline,
              borderColor: color.border,
              ...stackStyle({ direction: "column", gap: "none" }),
            }}
          >
            {SORT_KEYS.map((entry) => (
              <SortMenuItem
                key={entry.id}
                label={entry.label}
                checked={sortBy === entry.id}
                onClick={() => {
                  onSortBy(entry.id)
                  onOpenChange(false)
                }}
              />
            ))}
            <div style={{ paddingLeft: GAP.md, paddingRight: GAP.md, paddingTop: GAP.xs, paddingBottom: GAP.xs }}>
              <Divider />
            </div>
            {DIRS.map((entry) => (
              <SortMenuItem
                key={entry.id}
                label={entry.label}
                checked={sortDir === entry.id}
                onClick={() => {
                  onSortDir(entry.id)
                  onOpenChange(false)
                }}
              />
            ))}
          </div>
        </Motion.div>
      ) : null}
    </div>
  )
}

function SortMenuItem({
  label,
  checked,
  onClick,
}: {
  label: string
  checked: boolean
  onClick: () => void
}) {
  const [focused, setFocused] = useState(false)
  return (
    <div
      {...a11y({ role: "menuitemradio", "aria-label": label, "aria-selected": checked })}
      testId={`sort-${label}`}
      tabIndex={0}
      onFocus={() => {
        setFocused(true)
        setChromeFocused(true)
      }}
      onBlur={() => {
        setFocused(false)
        setChromeFocused(false)
      }}
      onClick={onClick}
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (isActivateKey(key)) onClick()
      }}
      style={{
        ...hitBox,
        height: measure.controlSm,
        minHeight: measure.controlSm,
        maxHeight: measure.controlSm,
        flexShrink: 0,
        ...stackStyle({ direction: "row", gap: "sm", align: "center" }),
        paddingLeft: GAP.md,
        paddingRight: GAP.md,
        overflow: "hidden",
        backgroundColor: fill.raised,
        cursor: "default",
        ...focusBorder(focused),
        hover: { backgroundColor: color.accent },
      }}
    >
      <Txt
        tone="foreground"
        size="body"
        weight={checked ? "medium" : "regular"}
        truncate
        style={{ flexGrow: 1, whiteSpace: "nowrap" }}
      >
        {label}
      </Txt>
      <div
        style={{
          width: SORT_CHECK_SLOT,
          height: SORT_CHECK_SLOT,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {checked ? <Icon name="check" color={color.foreground} size={14} /> : null}
      </div>
    </div>
  )
}
