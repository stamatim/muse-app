import { useState } from "react"

import { isActivateKey } from "./a11y.ts"
import { idlePress, isPressed, pressCancel, pressDown, pressUp } from "./press.ts"

export function usePress(disabled?: boolean) {
  const [state, setState] = useState(idlePress)
  const key = (event: { key?: string; keyChar?: string }) => (event.key ?? event.keyChar ?? "").toLowerCase()
  return {
    pressed: isPressed(state),
    onMouseDown: () => setState((current) => pressDown(current, disabled)),
    onMouseUp: () => setState(pressUp()),
    onMouseLeave: () => setState(pressCancel()),
    onKeyDown: (event: { key?: string; keyChar?: string }) => {
      if (isActivateKey(key(event))) setState((current) => pressDown(current, disabled))
    },
    onKeyUp: (event: { key?: string; keyChar?: string }) => {
      if (isActivateKey(key(event))) setState(pressUp())
    },
  }
}
