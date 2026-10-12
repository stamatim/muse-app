import type { ReactNode } from "react"

import { space } from "../../theme.ts"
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
    <div
      style={{
        flexGrow: 1,
        paddingLeft: space[5],
        paddingRight: space[5],
        paddingTop: space[10],
        display: "flex",
        flexDirection: "column",
        gap: space[2],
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
      {action ? <div style={{ paddingTop: space[2] }}>{action}</div> : null}
    </div>
  )
}
