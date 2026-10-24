import { color, stroke } from "./theme.ts"

/**
 * Solid `--ring` hairline while a control holds keyboard focus (pass `useChromeFocus().ring`;
 * gpuix has no :focus-visible). `borderRadius` follows the painted shape so a rounded control
 * never gets a square ring.
 */
export const focusBorder = (focused: boolean, restColor = "transparent", borderRadius?: number) => ({
  borderWidth: stroke.hairline,
  borderColor: focused ? color.ring : restColor,
  ...(borderRadius == null ? {} : { borderRadius }),
})
