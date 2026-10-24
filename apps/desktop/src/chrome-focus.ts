import { useEffect, useRef, useState } from "react"

/** Count of focused non-text chrome (buttons, sort, seek, volume). */
let chrome = 0
const listeners = new Set<(count: number) => void>()

const emit = () => {
  for (const listener of listeners) listener(chrome)
}

export const setChromeFocused = (focused: boolean) => {
  chrome = Math.max(0, chrome + (focused ? 1 : -1))
  emit()
}

export const useChromeFocused = (): boolean => {
  const [count, setCount] = useState(chrome)
  useEffect(() => {
    listeners.add(setCount)
    return () => {
      listeners.delete(setCount)
    }
  }, [])
  return count > 0
}

/**
 * `:focus-visible` stand-in. gpuix has none, and clicking a focusable control focuses it,
 * so a ring keyed on focus alone shows up on every click. The window root reports each
 * input here; rings only paint while the last one was keyboard navigation.
 */
let keyboard = false
const modalityListeners = new Set<(keyboard: boolean) => void>()

/** Keys that move or act on focus. Space is the window's play / pause, not navigation. */
const NAV_KEYS = new Set(["tab", "up", "down", "left", "right", "home", "end", "enter", "pageup", "pagedown"])

export const isNavigationKey = (key: string, mods?: { cmd?: boolean; ctrl?: boolean } | null): boolean =>
  !mods?.cmd && !mods?.ctrl && NAV_KEYS.has(key.toLowerCase())

export const setFocusModality = (next: "keyboard" | "pointer") => {
  const value = next === "keyboard"
  if (value === keyboard) return
  keyboard = value
  for (const listener of modalityListeners) listener(keyboard)
}

export const useKeyboardModality = (): boolean => {
  const [value, setValue] = useState(keyboard)
  useEffect(() => {
    modalityListeners.add(setValue)
    setValue(keyboard)
    return () => {
      modalityListeners.delete(setValue)
    }
  }, [])
  return value
}

/**
 * Focus state for one chrome control. Releases its share of the count on unmount,
 * so a focused control that disappears (confirm swaps, menus closing) cannot leave
 * the window thinking chrome still holds focus and swallowing list keys.
 */
export const useChromeFocus = () => {
  const [focused, setFocused] = useState(false)
  const keyboardNav = useKeyboardModality()
  const held = useRef(false)
  const set = (next: boolean) => {
    setFocused(next)
    if (held.current === next) return
    held.current = next
    setChromeFocused(next)
  }
  useEffect(
    () => () => {
      if (held.current) setChromeFocused(false)
      held.current = false
    },
    [],
  )
  /** `focused` gates keys; `ring` is what paints (keyboard focus only). */
  return { focused, ring: focused && keyboardNav, onFocus: () => set(true), onBlur: () => set(false) }
}
