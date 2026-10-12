import type { IconName } from "../../icons.ts"
import { color, measure, motion, radius } from "../../theme.ts"
import { Icon } from "./icon.tsx"

export type IconButtonSize = "sm" | "md" | "lg"

const boxes: Record<IconButtonSize, { box: number; icon: number }> = {
  sm: { box: measure.iconSm, icon: 14 },
  md: { box: measure.icon, icon: 16 },
  lg: { box: measure.play, icon: 16 },
}

export function IconButton({
  name,
  label,
  onClick,
  size = "md",
  tone = "ghost",
  disabled,
}: {
  name: IconName
  /** Accessible name. gpuix has no ARIA tree; also the automation testId. */
  label: string
  onClick?: () => void
  size?: IconButtonSize
  tone?: "ghost" | "accent" | "muted" | "active"
  disabled?: boolean
}) {
  const box = boxes[size]
  const fill =
    tone === "accent" ? color.accent : tone === "muted" ? color.overlay : tone === "active" ? color.overlayStrong : "transparent"
  const iconColor = tone === "accent" ? color.onAccent : tone === "active" ? color.accent : color.secondary
  return (
    <div
      testId={label}
      onClick={disabled ? undefined : onClick}
      style={{
        width: box.box,
        height: box.box,
        minWidth: box.box,
        minHeight: box.box,
        flexShrink: 0,
        borderRadius: radius.full,
        backgroundColor: fill,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "default",
        opacity: disabled ? motion.disabledOpacity : 1,
        hover: disabled ? undefined : { backgroundColor: tone === "accent" ? color.accent : color.overlay },
        active: disabled ? undefined : { opacity: motion.activeOpacity },
      }}
    >
      <Icon name={name} color={iconColor} size={box.icon} />
    </div>
  )
}
