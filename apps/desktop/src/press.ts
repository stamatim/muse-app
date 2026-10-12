/** Button press state machine. Down on pointer/key; up on release; never pressed when disabled. */

export type PressPhase = "idle" | "pressed"

export type PressState = {
  phase: PressPhase
}

export const idlePress = (): PressState => ({ phase: "idle" })

export const pressDown = (state: PressState, disabled = false): PressState => {
  if (disabled) return { phase: "idle" }
  if (state.phase === "pressed") return state
  return { phase: "pressed" }
}

export const pressUp = (): PressState => ({ phase: "idle" })

/** Pointer left the hit target. We cannot capture window mouseup in gpuix. */
export const pressCancel = (): PressState => ({ phase: "idle" })

export const isPressed = (state: PressState): boolean => state.phase === "pressed"
