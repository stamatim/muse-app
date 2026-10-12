import { color, radius } from "../../theme.ts"
import { Icon } from "./icon.tsx"

export function CoverArt({
  src,
  size,
  radius: corner = radius.sm,
}: {
  src?: string | null
  size: number
  radius?: number
}) {
  if (src) {
    return (
      <img
        src={src}
        objectFit="cover"
        style={{
          width: size,
          height: size,
          borderRadius: corner,
          flexShrink: 0,
        }}
      />
    )
  }
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: corner,
        backgroundColor: color.raised,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <Icon name="disc" color={color.muted} size={Math.max(12, Math.round(size * 0.38))} />
    </div>
  )
}
