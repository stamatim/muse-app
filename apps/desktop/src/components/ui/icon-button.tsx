import type { IconName } from "../../icons.ts"
import { color, motion, radius } from "../../theme.ts"
import { Icon } from "./icon.tsx"

export function IconButton({
  name,
  label,
  onClick,
  size = 28,
  iconSize = 14,
  tone = "ghost",
  disabled,
}: {
  name: IconName
  /** Accessible name. gpuix has no ARIA tree; also the automation testId. */
  label: string
  onClick?: () => void
  size?: number
  iconSize?: number
  tone?: "ghost" | "accent" | "muted"
  disabled?: boolean
}) {
  const fill = tone === "accent" ? color.accent : tone === "muted" ? color.overlay : "transparent"
  const iconColor = tone === "accent" ? color.onAccent : color.secondary
  return (
    <div
      testId={label}
      onClick={disabled ? undefined : onClick}
      style={{
        width: size,
        height: size,
        borderRadius: radius.full,
        backgroundColor: fill,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? motion.disabledOpacity : 1,
        hover: disabled ? undefined : { backgroundColor: tone === "accent" ? color.accent : color.overlay },
        active: disabled ? undefined : { opacity: motion.activeOpacity },
      }}
    >
      <Icon name={name} color={iconColor} size={iconSize} />
    </div>
  )
}
