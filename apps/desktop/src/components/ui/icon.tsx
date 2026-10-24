import type { IconName } from "../../icons.ts"
import { passthrough } from "../../hit.ts"
import { ICONS } from "../../icons.ts"

export function Icon({
  name,
  size = 15,
  color,
}: {
  name: IconName
  size?: number
  color: string
}) {
  return <svg source={ICONS[name]} style={{ ...passthrough, width: size, height: size, color }} />
}
