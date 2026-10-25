/** GPUI hit-testing. Clicks do not bubble; only filled or positioned nodes get a hitbox. */

import { measure } from "./theme.ts"

export const passthrough = { pointerEvents: "none" as const }

/** Enlarge a visual control to the desktop hit floor without taking extra layout space. */
export const expandHit = (visual: number, min = measure.control) => {
  const hit = Math.max(visual, min)
  return { visual, hit, inset: (visual - hit) / 2 }
}

/** Overlays must steal both clicks and wheel from whatever is painted behind. */
export const capturePointer = { pointerEvents: "auto" as const }

/**
 * Positioned nodes get a hitbox even without a fill. Use this on the node that
 * owns `onClick` so ghost/transparent chrome still receives the press.
 */
export const hitBox = { position: "relative" as const }

export const isHitFill = (backgroundColor: string | undefined | null): boolean =>
  typeof backgroundColor === "string" && backgroundColor.length > 0 && backgroundColor !== "transparent"

export const hitStyle = (backgroundColor?: string) => ({
  ...hitBox,
  ...(isHitFill(backgroundColor) ? { backgroundColor } : {}),
})
