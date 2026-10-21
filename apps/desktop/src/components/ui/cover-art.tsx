import { color, radius } from "../../theme.ts"
import { Icon } from "./icon.tsx"
import { Skeleton } from "./skeleton.tsx"

export function CoverArt({
  src,
  size,
  radius: corner = radius.sm,
  loading,
}: {
  src?: string | null
  size: number
  radius?: number
  loading?: boolean
}) {
  if (loading && !src) {
    return <Skeleton width={size} height={size} corner={corner} />
  }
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
          pointerEvents: "none",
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
        // Covers sit inside clickable rows and the player; never eat the click.
        pointerEvents: "none",
      }}
    >
      <Icon name="disc" color={color.muted} size={Math.max(12, Math.round(size * 0.38))} />
    </div>
  )
}
