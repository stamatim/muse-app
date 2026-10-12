import type { ReactNode } from "react"

import { GAP } from "../../layout.ts"
import { VStack } from "./stack.tsx"
import { Txt } from "./txt.tsx"

export function EmptyState({
  title,
  detail,
  action,
}: {
  title: string
  detail?: ReactNode
  action?: ReactNode
}) {
  return (
    <VStack
      gap="sm"
      grow
      style={{
        paddingLeft: GAP.xl,
        paddingRight: GAP.xl,
        paddingTop: GAP.xl * 2,
      }}
    >
      <Txt tone="secondary" size="bodyLg">
        {title}
      </Txt>
      {detail ? (
        <Txt tone="tertiary" size="caption">
          {detail}
        </Txt>
      ) : null}
      {action ? <VStack gap="sm">{action}</VStack> : null}
    </VStack>
  )
}
