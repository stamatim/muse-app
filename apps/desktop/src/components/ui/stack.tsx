import type { PublicInstance, StyleDesc } from "@gpuix/react"
import { Children, type ReactNode, type Ref } from "react"

import { a11y, type A11yProps } from "../../a11y.ts"
import {
  stackStyle,
  type AlignToken,
  type GapToken,
  type JustifyToken,
  type StackDirection,
} from "../../layout.ts"
import { Divider } from "./divider.tsx"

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
  ref,
  style,
  onClick,
  onMouseEnter,
  onMouseLeave,
  label,
  ...a11yProps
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
  ref?: Ref<PublicInstance>
  style?: StyleDesc
  onClick?: () => void
  onMouseEnter?: () => void
  onMouseLeave?: () => void
  /** Convenience alias for `aria-label`. */
  label?: string
} & A11yProps) {
  const items = divider ? withDividers(children, direction) : children
  return (
    <div
      ref={ref}
      {...a11y({ ...a11yProps, "aria-label": a11yProps["aria-label"] ?? label })}
      testId={testId}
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
      out.push(<Divider key={`divider-${index}`} orientation={direction === "row" ? "vertical" : "horizontal"} />)
    }
    out.push(child)
  })
  return out
}
