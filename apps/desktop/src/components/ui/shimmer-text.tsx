import { Txt, type Tone, type TypeSize } from "./txt.tsx"
import { shimmerOpacity } from "../../shimmer.ts"

export function ShimmerText({
  children,
  active,
  nowMs,
  tone = "tertiary",
  size = "micro",
}: {
  children: string
  active: boolean
  nowMs: number
  tone?: Tone
  size?: TypeSize
}) {
  return (
    <Txt
      tone={tone}
      size={size}
      truncate
      style={{
        flexGrow: 1,
        minWidth: 0,
        opacity: active ? shimmerOpacity(nowMs) : 1,
      }}
    >
      {children}
    </Txt>
  )
}
