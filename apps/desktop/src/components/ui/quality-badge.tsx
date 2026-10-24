import { measure } from "../../theme.ts"
import { Chip } from "./chip.tsx"
import { HStack } from "./stack.tsx"

export function QualityBadge({ label }: { label: string }) {
  return (
    <HStack justify="end" style={{ width: measure.badgeCol, flexShrink: 0 }}>
      {label ? (
        <Chip variant="outline" size="xs" testId="quality-badge">
          {label}
        </Chip>
      ) : null}
    </HStack>
  )
}
