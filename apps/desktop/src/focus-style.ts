import { color, stroke } from "./theme.ts"

/** Solid `--ring` hairline while a control holds keyboard focus. gpuix has no :focus-visible. */
export const focusBorder = (focused: boolean, restColor = "transparent") => ({
  borderWidth: stroke.hairline,
  borderColor: focused ? color.ring : restColor,
})
