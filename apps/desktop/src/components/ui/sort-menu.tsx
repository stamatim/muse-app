import { useState } from "react"
import type { TrackSort } from "@muse/domain"

import { useChromeFocus } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { motion as Motion } from "@gpuix/react"

import { GAP, stackStyle } from "../../layout.ts"
import { overlayEnter, prefersReducedMotion } from "../../press-paint.ts"
import { color, measure, radius, stroke } from "../../theme.ts"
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
  const chrome = useChromeFocus()
  const enter = overlayEnter(prefersReducedMotion())
  /** Key rows then direction rows, in paint order, for arrow-key travel. */
  const rows = [
    ...SORT_KEYS.map((entry) => ({ checked: sortBy === entry.id, pick: () => onSortBy(entry.id) })),
    ...DIRS.map((entry) => ({ checked: sortDir === entry.id, pick: () => onSortDir(entry.id) })),
  ]
  const [active, setActive] = useState(-1)
  const openMenu = () => {
    setActive(Math.max(0, rows.findIndex((row) => row.checked)))
    onOpenChange(true)
  }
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
        testId="sort-menu"
        tabIndex={0}
        onFocus={chrome.onFocus}
        onBlur={chrome.onBlur}
        onKeyDown={(event) => {
          const key = (event.key ?? event.keyChar ?? "").toLowerCase()
          // Space stays the window play / pause key, so Enter opens and picks.
          if (!open) {
            if (key === "enter" || key === "down") openMenu()
            return
          }
          if (key === "down") setActive((current) => Math.min(rows.length - 1, current + 1))
          else if (key === "up") setActive((current) => Math.max(0, current - 1))
          else if (key === "enter") {
            rows[active]?.pick()
            onOpenChange(false)
          } else if (key === "escape") onOpenChange(false)
        }}
        onClick={() => (open ? onOpenChange(false) : openMenu())}
        style={{
          ...stackStyle({ direction: "row", gap: "xs", align: "center" }),
          height: measure.controlSm,
          minHeight: measure.controlSm,
          maxHeight: measure.controlSm,
          flexShrink: 0,
          paddingLeft: GAP.md,
          paddingRight: GAP.sm,
          borderRadius: radius.md,
          backgroundColor: open ? color.overlayStrong : "transparent",
          overflow: "hidden",
          cursor: "default",
          ...focusBorder(chrome.ring),
          hover: { backgroundColor: color.overlay },
        }}
      >
        <Txt tone={open ? "text" : "tertiary"} size="caption" weight="medium" style={{ whiteSpace: "nowrap" }}>
          Sort
        </Txt>
        <Icon name="chevronDown" color={open ? color.text : color.tertiary} size={14} />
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
          testId="sort-menu-panel"
          style={{
            paddingTop: GAP.xs,
            paddingBottom: GAP.xs,
            borderRadius: radius.md,
            backgroundColor: color.raised,
            borderWidth: stroke.hairline,
            borderColor: color.borderStrong,
            ...stackStyle({ direction: "column", gap: "none" }),
          }}
        >
          {SORT_KEYS.map((entry, index) => (
            <SortMenuItem
              key={entry.id}
              label={entry.label}
              checked={sortBy === entry.id}
              active={active === index}
              onHover={() => setActive(index)}
              onClick={() => {
                onSortBy(entry.id)
                onOpenChange(false)
              }}
            />
          ))}
          <div
            style={{
              height: stroke.hairline,
              marginTop: GAP.xs,
              marginBottom: GAP.xs,
              marginLeft: GAP.md,
              marginRight: GAP.md,
              backgroundColor: color.border,
              flexShrink: 0,
            }}
          />
          {DIRS.map((entry, index) => (
            <SortMenuItem
              key={entry.id}
              label={entry.label}
              checked={sortDir === entry.id}
              active={active === SORT_KEYS.length + index}
              onHover={() => setActive(SORT_KEYS.length + index)}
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
  active,
  onHover,
  onClick,
}: {
  label: string
  checked: boolean
  active: boolean
  onHover: () => void
  onClick: () => void
}) {
  return (
    <div
      testId={`sort-${label}`}
      onClick={onClick}
      onMouseEnter={onHover}
      style={{
        height: measure.controlSm,
        minHeight: measure.controlSm,
        maxHeight: measure.controlSm,
        flexShrink: 0,
        ...stackStyle({ direction: "row", gap: "sm", align: "center" }),
        paddingLeft: GAP.md,
        paddingRight: GAP.md,
        overflow: "hidden",
        cursor: "default",
        backgroundColor: active ? color.overlay : "transparent",
      }}
    >
      <Txt
        tone="text"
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
        {checked ? <Icon name="check" color={color.text} size={14} /> : null}
      </div>
    </div>
  )
}
