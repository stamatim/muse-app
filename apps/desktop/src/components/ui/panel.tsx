import type { StyleDesc } from "@gpuix/react"
import type { ReactNode } from "react"

import { GAP } from "../../layout.ts"
import { color, radius, stroke } from "../../theme.ts"
import { VStack } from "./stack.tsx"

export function Panel({
  children,
  compact,
  testId,
  style,
}: {
  children?: ReactNode
  compact?: boolean
  testId?: string
  style?: StyleDesc
}) {
  const pad = compact ? GAP.lg : GAP.xl
  return (
    <VStack
      testId={testId}
      gap={compact ? "md" : "lg"}
      style={{
        width: "100%",
        flexShrink: 0,
        paddingTop: pad,
        paddingBottom: pad,
        paddingLeft: pad,
        paddingRight: pad,
        borderRadius: radius.xl,
        backgroundColor: color.card,
        borderWidth: stroke.hairline,
        borderColor: color.borderSubtle,
        ...style,
      }}
    >
      {children}
    </VStack>
  )
}
