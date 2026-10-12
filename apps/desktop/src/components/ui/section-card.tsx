import type { ReactNode } from "react"

import { GAP } from "../../layout.ts"
import { color, radius, stroke } from "../../theme.ts"
import { HStack, VStack } from "./stack.tsx"
import { Txt } from "./txt.tsx"

/** ElevenLabs-style titled section: title + muted line, then controls, then trailing actions. */
export function SectionCard({
  title,
  description,
  children,
  actions,
  compact,
  testId,
}: {
  title: string
  description?: string
  children?: ReactNode
  actions?: ReactNode
  compact?: boolean
  testId?: string
}) {
  return (
    <VStack
      testId={testId}
      gap={compact ? "md" : "lg"}
      style={{
        width: "100%",
        flexShrink: 0,
        paddingTop: compact ? GAP.lg : GAP.xl,
        paddingBottom: compact ? GAP.lg : GAP.xl,
        paddingLeft: compact ? GAP.lg : GAP.xl,
        paddingRight: compact ? GAP.lg : GAP.xl,
        borderRadius: radius.lg,
        backgroundColor: color.raised,
        borderWidth: stroke.hairline,
        borderColor: color.border,
      }}
    >
      <VStack gap="xs">
        <Txt size="title" weight="semibold">
          {title}
        </Txt>
        {description ? (
          <Txt tone="tertiary" size="caption">
            {description}
          </Txt>
        ) : null}
      </VStack>
      {children}
      {actions ? (
        <HStack gap="sm" justify="end" style={{ flexShrink: 0 }}>
          {actions}
        </HStack>
      ) : null}
    </VStack>
  )
}
