import type { ReactNode } from "react"

import { scrollYGrow } from "../../scroll.ts"
import { Container } from "./container.tsx"

export function Page({
  children,
  maxWidth = 640,
}: {
  children?: ReactNode
  maxWidth?: number
}) {
  return (
    <Container kind="page" maxWidth={maxWidth} style={scrollYGrow}>
      {children}
    </Container>
  )
}
