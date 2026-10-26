import type { TrackSort } from "@muse/domain"
import { motion as Motion } from "@gpuix/react"
import { useEffect, useState } from "react"

import { a11y, isActivateKey } from "../../a11y.ts"
import { useChromeFocus } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { capturePointer, hitBox } from "../../hit.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { applyMenuKey, interpretMenuKey } from "../../menu-nav.ts"
import { overlayEnter, prefersReducedMotion } from "../../press-paint.ts"
import { color, fill, measure, radius, stroke, type } from "../../theme.ts"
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
  const enter = overlayEnter(prefersReducedMotion())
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
            tabIndex={0}
            autoFocus
            onKeyDown={onMenuKey}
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
            <div style={{ paddingLeft: GAP.md, paddingRight: GAP.md, paddingTop: GAP.xs, paddingBottom: GAP.xs }}>
              <Divider />
            </div>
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
        ...hitBox,
        height: measure.control,
        minHeight: measure.control,
        maxHeight: measure.control,
        flexShrink: 0,
        ...stackStyle({ direction: "row", gap: "sm", align: "center" }),
        paddingLeft: GAP.md,
        paddingRight: GAP.md,
        overflow: "hidden",
        backgroundColor: active ? fill.raisedHover : fill.raised,
        cursor: "default",
        ...focusBorder(chrome.ring || active),
        hover: { backgroundColor: fill.raisedHover },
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
        {checked ? <Icon name="check" color={color.foreground} size={type.size.bodyLg} /> : null}
      </div>
    </div>
  )
}
