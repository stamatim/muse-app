import type { ReactNode } from "react"

import { color, radius, space, stroke } from "../../theme.ts"
import { Txt } from "./txt.tsx"

/** ElevenLabs-style titled section: title + muted line, then controls, then right-aligned actions. */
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
  const pad = compact ? space[4] : space[5]
  return (
    <div
      testId={testId}
      style={{
        width: "100%",
        flexShrink: 0,
        paddingTop: pad,
        paddingBottom: pad,
        paddingLeft: pad,
        paddingRight: pad,
        borderRadius: radius.lg,
        backgroundColor: color.raised,
        borderWidth: stroke.hairline,
        borderColor: color.border,
        display: "flex",
        flexDirection: "column",
        gap: compact ? space[3] : space[4],
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: space[1] }}>
        <Txt size="title" weight="semibold">
          {title}
        </Txt>
        {description ? (
          <Txt tone="tertiary" size="caption">
            {description}
          </Txt>
        ) : null}
      </div>
      {children}
      {actions ? (
        <div
          style={{
            display: "flex",
            flexDirection: "row",
            justifyContent: "flex-end",
            alignItems: "center",
            gap: space[2],
            flexShrink: 0,
          }}
        >
          {actions}
        </div>
      ) : null}
    </div>
  )
}
