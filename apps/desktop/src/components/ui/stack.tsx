import type { StyleDesc } from "@gpuix/react"
import { Children, type ReactNode } from "react"

import type { A11yProps } from "../../a11y.ts"

import {
  stackStyle,
  type AlignToken,
  type GapToken,
  type JustifyToken,
  type StackDirection,
} from "../../layout.ts"
import { color, stroke } from "../../theme.ts"

export function Stack({
  children,
  direction = "column",
  gap = "md",
  align,
  justify,
  wrap,
  grow,
  divider,
  testId,
  style,
  onClick,
  onMouseEnter,
  onMouseLeave,
  role,
  ...a11y
}: {
  children?: ReactNode
  direction?: StackDirection
  gap?: GapToken | number
  align?: AlignToken
  justify?: JustifyToken
  wrap?: boolean
  grow?: boolean
  divider?: boolean
  testId?: string
  style?: StyleDesc
  onClick?: () => void
  onMouseEnter?: () => void
  onMouseLeave?: () => void
} & A11yProps) {
  const items = divider ? withDividers(children, direction) : children
  return (
    <div
      testId={testId}
      role={role}
      {...a11y}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        ...stackStyle({ direction, gap, align, justify, wrap, grow }),
        ...style,
      }}
    >
      {items}
    </div>
  )
}

export function VStack(props: Omit<Parameters<typeof Stack>[0], "direction">) {
  return <Stack {...props} direction="column" />
}

export function HStack(props: Omit<Parameters<typeof Stack>[0], "direction">) {
  return <Stack {...props} direction="row" />
}

export function Spacer() {
  return <div style={{ flexGrow: 1, minWidth: 0, minHeight: 0, flexShrink: 1 }} />
}

const withDividers = (children: ReactNode, direction: StackDirection): ReactNode => {
  const items = Children.toArray(children).filter((child) => child != null)
  if (items.length <= 1) return items
  const out: ReactNode[] = []
  items.forEach((child, index) => {
    if (index > 0) {
      out.push(
        <div
          key={`divider-${index}`}
          style={
            direction === "row"
              ? { width: stroke.hairline, alignSelf: "stretch", backgroundColor: color.divider, flexShrink: 0 }
              : { height: stroke.hairline, width: "100%", backgroundColor: color.divider, flexShrink: 0 }
          }
        />,
      )
    }
    out.push(child)
  })
  return out
}
