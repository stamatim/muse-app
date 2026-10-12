import { selectionSummary } from "../../track-actions.ts"
import { color, measure, space, stroke } from "../../theme.ts"
import { Button } from "./button.tsx"
import { Txt } from "./txt.tsx"

export function SelectionBar({
  count,
  busy,
  canProcess,
  canDjOn,
  canDjOff,
  canCold,
  onProcess,
  onDjOn,
  onDjOff,
  onCold,
  onTrash,
  onIdentify,
  onPlayNext,
  onAddQueue,
  onClear,
}: {
  count: number
  busy: boolean
  canProcess: boolean
  canDjOn: boolean
  canDjOff: boolean
  canCold: boolean
  onProcess: () => void
  onDjOn: () => void
  onDjOff: () => void
  onCold: () => void
  onTrash: () => void
  onIdentify: () => void
  onPlayNext: () => void
  onAddQueue: () => void
  onClear: () => void
}) {
  if (count < 2) return null
  return (
    <div
      testId="selection-bar"
      style={{
        height: measure.control,
        minHeight: measure.control,
        paddingLeft: space[4],
        paddingRight: space[4],
        borderWidth: stroke.hairline,
        borderColor: color.border,
        backgroundColor: color.raised,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: space[2],
        flexShrink: 0,
      }}
    >
      <Txt size="caption" weight="medium" style={{ flexGrow: 1 }}>
        {selectionSummary(count)}
      </Txt>
      <Button size="sm" variant="outline" disabled={busy} onClick={onPlayNext}>
        Play next
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={onAddQueue}>
        Add to queue
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={onIdentify}>
        Identify
      </Button>
      {canProcess ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={onProcess}>
          Process
        </Button>
      ) : null}
      {canDjOn ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={onDjOn}>
          Add to DJ
        </Button>
      ) : null}
      {canDjOff ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={onDjOff}>
          Remove DJ
        </Button>
      ) : null}
      {canCold ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={onCold}>
          Cold storage
        </Button>
      ) : null}
      <Button size="sm" variant="destructive" disabled={busy} onClick={onTrash}>
        Trash…
      </Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={onClear}>
        Clear
      </Button>
    </div>
  )
}
