import { useState } from "react"

export function useTypingGate() {
  const [typing, setTyping] = useState(0)
  const markTyping = (focused: boolean) => setTyping((count) => Math.max(0, count + (focused ? 1 : -1)))
  return { typing, markTyping }
}
