import { useState, type ReactNode } from "react"

import { color, measure, radius, space, stroke, type } from "../../theme.ts"
import { Icon } from "./icon.tsx"
import { Txt } from "./txt.tsx"

function FieldShell({
  focused,
  children,
}: {
  focused: boolean
  children: ReactNode
}) {
  return (
    <div
      style={{
        height: measure.control,
        minHeight: measure.control,
        maxHeight: measure.control,
        flexShrink: 0,
        paddingLeft: space[3],
        paddingRight: space[3],
        borderRadius: radius.md,
        backgroundColor: color.raised,
        borderWidth: stroke.hairline,
        borderColor: focused ? color.accent : color.border,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: space[2],
        overflow: "hidden",
      }}
    >
      {children}
    </div>
  )
}

function FieldInput({
  value,
  placeholder,
  onChange,
  onFocus,
  onBlur,
}: {
  value: string
  placeholder?: string
  onChange: (value: string) => void
  onFocus: () => void
  onBlur: () => void
}) {
  return (
    <input
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.value ?? "")}
      onFocus={onFocus}
      onBlur={onBlur}
      theme={{ caret: color.accent }}
      style={{
        flexGrow: 1,
        minWidth: 0,
        fontSize: type.size.bodyLg,
        fontFamily: type.family,
        color: color.text,
      }}
    />
  )
}

export function TextField({
  label,
  value,
  placeholder,
  onChange,
  onFocusChange,
}: {
  label: string
  value: string
  placeholder?: string
  onChange: (value: string) => void
  onFocusChange?: (focused: boolean) => void
}) {
  const [focused, setFocused] = useState(false)
  const set = (next: boolean) => {
    setFocused(next)
    onFocusChange?.(next)
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: space[2] }}>
      <Txt tone="tertiary" size="micro" weight="semibold">
        {label}
      </Txt>
      <FieldShell focused={focused}>
        <FieldInput
          value={value}
          placeholder={placeholder}
          onChange={onChange}
          onFocus={() => set(true)}
          onBlur={() => set(false)}
        />
      </FieldShell>
    </div>
  )
}

export function SearchField({
  value,
  placeholder,
  onChange,
  onFocusChange,
}: {
  value: string
  placeholder?: string
  onChange: (value: string) => void
  onFocusChange?: (focused: boolean) => void
}) {
  const [focused, setFocused] = useState(false)
  const set = (next: boolean) => {
    setFocused(next)
    onFocusChange?.(next)
  }
  return (
    <div style={{ flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: space[2] }}>
      <Txt tone="tertiary" size="micro" weight="semibold">
        Search
      </Txt>
      <FieldShell focused={focused}>
        <Icon name="search" color={color.tertiary} />
        <FieldInput
          value={value}
          placeholder={placeholder}
          onChange={onChange}
          onFocus={() => set(true)}
          onBlur={() => set(false)}
        />
      </FieldShell>
    </div>
  )
}
