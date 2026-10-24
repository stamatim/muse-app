import { a11y } from "../../a11y.ts"
import { color, stroke } from "../../theme.ts"

export function Divider({
  orientation = "horizontal",
  testId,
}: {
  orientation?: "horizontal" | "vertical"
  testId?: string
}) {
  const vertical = orientation === "vertical"
  return (
    <div
      {...a11y({ role: "separator" })}
      testId={testId}
      style={
        vertical
          ? { width: stroke.hairline, alignSelf: "stretch", height: "100%", backgroundColor: color.separator, flexShrink: 0 }
          : { height: stroke.hairline, width: "100%", backgroundColor: color.separator, flexShrink: 0 }
      }
    />
  )
}
