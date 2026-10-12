import { DURATION_SEC, EASE_OUT } from "./easing.ts"
import { motion } from "./theme.ts"

/** Emil's target. gpuix StyleDesc / MotionStyle have no transform, so we emulate. */
export const PRESS_TARGET_SCALE = 0.97
/** 1px per side ≈ 0.95 on a 40px control — closest even-pixel stand-in for 0.97. */
export const PRESS_INSET = 1

export const prefersReducedMotion = (
  env: Record<string, string | undefined> = typeof process === "undefined" ? {} : process.env,
): boolean => {
  const raw = env.MUSE_REDUCED_MOTION ?? env.MUSE_REDUCE_MOTION
  return raw === "1" || raw === "true"
}

export const pressOpacity = (pressed: boolean, disabled: boolean, hovered = false): number => {
  if (disabled) return motion.disabledOpacity
  if (pressed) return motion.activeOpacity
  if (hovered) return motion.hoverOpacity
  return 1
}

export const pressInset = (pressed: boolean, disabled: boolean, reduced: boolean): number => {
  if (disabled || reduced || !pressed) return 0
  return PRESS_INSET
}

export const innerSize = (outer: number, inset: number): number => Math.max(0, outer - inset * 2)

export const pressTransition = (reduced: boolean) => ({
  duration: reduced ? 0.01 : DURATION_SEC.press,
  ease: EASE_OUT,
})

export const enterTransition = (reduced: boolean) => ({
  duration: reduced ? 0.01 : DURATION_SEC.enter,
  ease: EASE_OUT,
})

export const overlayEnter = (reduced: boolean) =>
  reduced
    ? { initial: false as const, animate: { opacity: 1 }, transition: enterTransition(true) }
    : { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: enterTransition(false) }
