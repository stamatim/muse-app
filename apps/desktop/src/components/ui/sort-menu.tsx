import { useState } from "react"
import type { TrackSort } from "@muse/domain"

import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { color, measure, radius, space, stroke } from "../../theme.ts"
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
          if (key === "enter" || key === "space" || key === " ") onOpenChange(!open)
          if (key === "escape") onOpenChange(false)
        }}
        onClick={() => onOpenChange(!open)}
        style={{
          height: measure.controlSm,
          minHeight: measure.controlSm,
          maxHeight: measure.controlSm,
          flexShrink: 0,
          paddingLeft: space[3],
          paddingRight: space[2],
          borderRadius: radius.md,
          backgroundColor: open ? color.overlayStrong : "transparent",
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: space[1],
          overflow: "hidden",
          cursor: "default",
          ...focusBorder(focused || open),
          hover: { backgroundColor: color.overlay },
        }}
      >
        <Txt tone={open ? "text" : "tertiary"} size="caption" weight="medium" style={{ whiteSpace: "nowrap" }}>
          Sort
        </Txt>
        <Icon name="chevronDown" color={open ? color.text : color.tertiary} size={14} />
      </div>
      {open ? (
        <div
          testId="sort-menu-panel"
          style={{
            position: "absolute",
            top: measure.controlSm + space[1],
            right: 0,
            width: SORT_MENU_WIDTH,
            paddingTop: space[1],
            paddingBottom: space[1],
            borderRadius: radius.md,
            backgroundColor: color.raised,
            borderWidth: stroke.hairline,
            borderColor: color.borderStrong,
            display: "flex",
            flexDirection: "column",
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
          <div
            style={{
              height: stroke.hairline,
              marginTop: space[1],
              marginBottom: space[1],
              marginLeft: space[3],
              marginRight: space[3],
              backgroundColor: color.border,
              flexShrink: 0,
            }}
          />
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
  return (
    <div
      testId={`sort-${label}`}
      onClick={onClick}
      style={{
        height: measure.controlSm,
        minHeight: measure.controlSm,
        maxHeight: measure.controlSm,
        flexShrink: 0,
        paddingLeft: space[3],
        paddingRight: space[3],
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: space[2],
        overflow: "hidden",
        cursor: "default",
        hover: { backgroundColor: color.overlay },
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
