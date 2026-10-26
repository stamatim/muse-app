import type { TrackSort } from "@muse/domain"
import { useEffect, useState } from "react"

import { a11y, isActivateKey } from "../../a11y.ts"
import { useChromeFocus } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { hitBox } from "../../hit.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { applyMenuKey, interpretMenuKey } from "../../menu-nav.ts"
import { color, fill, measure, radius, type } from "../../theme.ts"
import { Icon } from "./icon.tsx"
import { MENU_SURFACE_FILL, MenuSeparator, MenuSurface, menuRowStyle } from "./menu.tsx"
import { Txt } from "./txt.tsx"

export const SORT_CHECK_SLOT = 16
export const SORT_MENU_WIDTH = measure.menu

export const SORT_KEYS: { id: TrackSort; label: string }[] = [
  { id: "title", label: "Title" },
  { id: "artist", label: "Artist" },
  { id: "album", label: "Album" },
  { id: "duration", label: "Time" },
  { id: "bpm", label: "BPM" },
  { id: "key", label: "Key" },
  { id: "format", label: "Format" },
  { id: "sampleRate", label: "Rate" },
  { id: "source", label: "Source" },
]

const DIRS: { id: "asc" | "desc"; label: string }[] = [
  { id: "asc", label: "Ascending" },
  { id: "desc", label: "Descending" },
]

type SortEntry =
  | { kind: "key"; id: TrackSort; label: string }
  | { kind: "dir"; id: "asc" | "desc"; label: string }

const SORT_ENTRIES: SortEntry[] = [
  ...SORT_KEYS.map((entry) => ({ kind: "key" as const, id: entry.id, label: entry.label })),
  ...DIRS.map((entry) => ({ kind: "dir" as const, id: entry.id, label: entry.label })),
]

const SORT_ENABLED = SORT_ENTRIES.map(() => true)

type MenuKeyEvent = { key?: string; keyChar?: string; stopPropagation?: () => void }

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
  const [active, setActive] = useState(0)

  useEffect(() => {
    if (open) setActive(0)
  }, [open])

  const pick = (entry: SortEntry) => {
    if (entry.kind === "key") onSortBy(entry.id)
    else onSortDir(entry.id)
    onOpenChange(false)
  }

  const onMenuKey = (event: MenuKeyEvent) => {
    if (!open) return
    const command = interpretMenuKey(event.key ?? event.keyChar ?? "")
    if (!command) return
    event.stopPropagation?.()
    if (command.type === "dismiss") {
      onOpenChange(false)
      return
    }
    if (command.type === "activate") {
      const entry = SORT_ENTRIES[active]
      if (entry) pick(entry)
      return
    }
    setActive((current) => applyMenuKey(SORT_ENABLED, current, command))
  }

  return (
    <div
      onMouseDownOutside={() => {
        if (open) onOpenChange(false)
      }}
      onKeyDown={onMenuKey}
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
        onFocus={chrome.onFocus}
        onBlur={chrome.onBlur}
        onKeyDown={(event) => {
          const key = (event.key ?? event.keyChar ?? "").toLowerCase()
          if (isActivateKey(key)) {
            onOpenChange(!open)
            return
          }
          if (key === "escape") {
            onOpenChange(false)
            return
          }
          if (open) onMenuKey(event)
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
          ...focusBorder(chrome.ring),
          hover: { backgroundColor: color.accent },
        }}
      >
        <Txt tone={open ? "foreground" : "muted"} size="caption" weight="medium" style={{ whiteSpace: "nowrap" }}>
          Sort
        </Txt>
        <Icon name="chevronDown" color={open ? color.foreground : color.mutedForeground} size={type.size.bodyLg} />
      </div>
      {open ? (
        <MenuSurface
          testId="sort-menu-panel"
          label="Sort tracks"
          width={SORT_MENU_WIDTH}
          overlay={{ side: "bottom", align: "end", gap: GAP.xs }}
          onKeyDown={onMenuKey}
          onMouseDownOutside={() => onOpenChange(false)}
        >
          {SORT_KEYS.map((entry, index) => (
            <SortMenuItem
              key={entry.id}
              label={entry.label}
              checked={sortBy === entry.id}
              active={index === active}
              onClick={() => pick({ kind: "key", id: entry.id, label: entry.label })}
              onMenuKey={onMenuKey}
            />
          ))}
          <MenuSeparator />
          {DIRS.map((entry, index) => (
            <SortMenuItem
              key={entry.id}
              label={entry.label}
              checked={sortDir === entry.id}
              active={SORT_KEYS.length + index === active}
              onClick={() => pick({ kind: "dir", id: entry.id, label: entry.label })}
              onMenuKey={onMenuKey}
            />
          ))}
        </MenuSurface>
      ) : null}
    </div>
  )
}

function SortMenuItem({
  label,
  checked,
  active,
  onClick,
  onMenuKey,
}: {
  label: string
  checked: boolean
  active: boolean
  onClick: () => void
  onMenuKey: (event: MenuKeyEvent) => void
}) {
  const chrome = useChromeFocus()
  return (
    <div
      {...a11y({ role: "menuitemradio", "aria-label": label, "aria-checked": checked })}
      testId={`sort-${label}`}
      tabIndex={active ? 0 : -1}
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onClick={onClick}
      onKeyDown={onMenuKey}
      style={{
        ...menuRowStyle(active),
        overflow: "hidden",
        ...focusBorder(chrome.ring || active),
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
          backgroundColor: active ? fill.raisedHover : MENU_SURFACE_FILL,
        }}
      >
        {checked ? <Icon name="check" color={color.foreground} size={type.size.bodyLg} /> : null}
      </div>
    </div>
  )
}
