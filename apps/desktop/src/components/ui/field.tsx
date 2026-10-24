import { useState, type ReactNode } from "react"

import { a11y } from "../../a11y.ts"
import { GAP } from "../../layout.ts"
import { color, fill, measure, radius, stroke, type } from "../../theme.ts"
import { Icon } from "./icon.tsx"
import { HStack, VStack } from "./stack.tsx"
import { Txt } from "./txt.tsx"

function FieldShell({
  focused,
  children,
}: {
  focused: boolean
  children: ReactNode
}) {
  return (
    <HStack
      gap="sm"
      style={{
        height: measure.control,
        minHeight: measure.control,
        maxHeight: measure.control,
        flexShrink: 0,
        paddingLeft: GAP.md,
        paddingRight: GAP.md,
        borderRadius: radius.md,
        backgroundColor: fill.input,
        borderWidth: stroke.hairline,
        borderColor: focused ? color.ring : color.input,
        overflow: "hidden",
      }}
    >
      {children}
    </HStack>
  )
}

function FieldInput({
  value,
  placeholder,
  onChange,
  onSubmit,
  onFocus,
  onBlur,
  ariaLabel,
}: {
  value: string
  placeholder?: string
  onChange: (value: string) => void
  onSubmit?: () => void
  onFocus: () => void
  onBlur: () => void
  ariaLabel?: string
}) {
  return (
    <input
      {...a11y({ role: ariaLabel === "Search" ? "searchbox" : "textbox", "aria-label": ariaLabel })}
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.value ?? "")}
      onSubmit={onSubmit ? () => onSubmit() : undefined}
      onFocus={onFocus}
      onBlur={onBlur}
      theme={{ caret: color.ring }}
      style={{
        flexGrow: 1,
        minWidth: 0,
        fontSize: type.size.bodyLg,
        fontFamily: type.family,
        color: color.foreground,
      }}
    />
  )
}

export function TextField({
  label,
  value,
  placeholder,
  onChange,
  onSubmit,
  onFocusChange,
}: {
  label: string
  value: string
  placeholder?: string
  onChange: (value: string) => void
  /** Return in the field runs the form's primary action. */
  onSubmit?: () => void
  onFocusChange?: (focused: boolean) => void
}) {
  const [focused, setFocused] = useState(false)
  const set = (next: boolean) => {
    setFocused(next)
    onFocusChange?.(next)
  }
  return (
    <VStack gap="sm">
      <Txt tone="muted" size="micro" weight="semibold">
        {label}
      </Txt>
      <FieldShell focused={focused}>
        <FieldInput
          value={value}
          placeholder={placeholder}
          ariaLabel={label}
          onChange={onChange}
          onSubmit={onSubmit}
          onFocus={() => set(true)}
          onBlur={() => set(false)}
        />
      </FieldShell>
    </VStack>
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
    <VStack gap="sm" grow>
      <Txt tone="muted" size="micro" weight="semibold">
        Search
      </Txt>
      <FieldShell focused={focused}>
        <Icon name="search" color={color.mutedForeground} />
        <FieldInput
          value={value}
          placeholder={placeholder}
          ariaLabel="Search"
          onChange={onChange}
          onFocus={() => set(true)}
          onBlur={() => set(false)}
        />
      </FieldShell>
    </VStack>
  )
}
