import { useEffect, useState } from "react"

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
