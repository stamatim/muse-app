import { GAP } from "../../layout.ts"
import { selectionSummary } from "../../track-actions.ts"
import { color, measure, stroke } from "../../theme.ts"
import { Button } from "./button.tsx"
import { IconButton } from "./icon-button.tsx"
import { HStack, Spacer } from "./stack.tsx"
import { Txt } from "./txt.tsx"

/** List column width the full bar needs (measured in the gpuix test renderer, plus slack). */
export const SELECTION_BAR_FULL_MIN = 560

/**
 * Bulk bar for 2+ selected tracks. Queue and Trash stay one click; every other action
 * sits behind "More actions" (the row menu, with the same `actionsForTracks` labels), so
 * the bar fits the narrowest main column instead of clipping its trailing buttons.
 */
export function SelectionBar({
  count,
  busy,
  onPlayNext,
  onAddQueue,
  onMore,
  onTrash,
  onClear,
  compact,
}: {
  /** Narrow list column: queue actions fold into "More actions" (they are in that menu too). */
  compact?: boolean
  count: number
  busy: boolean
  onPlayNext: () => void
  onAddQueue: () => void
  /** Opens the track action menu at the pointer (or a default spot for Enter). */
  onMore: (event?: { x?: number; y?: number }) => void
  onTrash: () => void
  onClear: () => void
}) {
  if (count < 2) return null
  return (
    <HStack
      testId="selection-bar"
      gap="sm"
      style={{
        height: measure.control,
        minHeight: measure.control,
        paddingLeft: GAP.lg,
        paddingRight: GAP.lg,
        borderWidth: stroke.hairline,
        borderColor: color.border,
        backgroundColor: color.raised,
        flexShrink: 0,
      }}
    >
      <Txt size="caption" weight="medium">
        {selectionSummary(count)}
      </Txt>
      <Spacer />
      {compact ? null : (
        <>
          <Button size="sm" variant="outline" disabled={busy} onClick={onPlayNext}>
            Play next
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={onAddQueue}>
            Add to queue
          </Button>
        </>
      )}
      <IconButton name="more" size="sm" label="More actions" disabled={busy} onClick={onMore} />
      <Button size="sm" variant="destructive" disabled={busy} onClick={onTrash}>
        Move to Trash…
      </Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={onClear}>
        Clear
      </Button>
    </HStack>
  )
}
