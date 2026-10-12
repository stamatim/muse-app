import { color, stroke } from "./theme.ts"

/** Accent hairline while a control holds keyboard focus. gpuix has no :focus-visible. */
export const focusBorder = (focused: boolean, restColor = "transparent") => ({
  borderWidth: stroke.hairline,
  borderColor: focused ? color.accent : restColor,
})
