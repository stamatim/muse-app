import type { ReactNode } from "react"

import { a11y } from "../../a11y.ts"
import { HStack, VStack } from "./stack.tsx"
import { Panel } from "./panel.tsx"
import { Txt } from "./txt.tsx"

/** Raised card: title + muted line, then controls, then trailing actions. */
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
    <Panel compact={compact} testId={testId}>
      <VStack gap="xs">
        <div {...a11y({ role: "heading", "aria-level": 2 })}>
          <Txt size="title" weight="semibold">
            {title}
          </Txt>
        </div>
        {description ? (
          <Txt tone="muted" size="caption">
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
    </Panel>
  )
}
