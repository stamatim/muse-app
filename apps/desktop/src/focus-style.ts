import { color, stroke } from "./theme.ts"

/**
 * Accent hairline while a control holds keyboard focus (pass `useChromeFocus().ring`).
 * `borderRadius` follows the painted shape so a rounded control never gets a square ring.
 */
export const focusBorder = (focused: boolean, restColor = "transparent", borderRadius?: number) => ({
  borderWidth: stroke.hairline,
  borderColor: focused ? color.accent : restColor,
  ...(borderRadius == null ? {} : { borderRadius }),
})
