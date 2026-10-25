import { trackTitle, type NearMissDecision, type NearMissRecord, type TrackRecord } from "@muse/domain"

import { Button } from "../components/ui/button.tsx"
import { SectionCard } from "../components/ui/section-card.tsx"
import { Txt } from "../components/ui/txt.tsx"
import { GAP } from "../layout.ts"

export function NearMissReview({
  items,
  lookup,
  busy,
  onDecide,
}: {
  items: NearMissRecord[]
  lookup: (path: string) => TrackRecord | null
  busy: boolean
  onDecide: (item: NearMissRecord, decision: NearMissDecision) => void
}) {
  const item = items[0]
  if (!item) return null
  const incoming = lookup(item.path)
  const candidate = lookup(item.candidate)
  const left = incoming ? trackTitle(incoming) : item.path.split("/").at(-1)
  const right = candidate ? trackTitle(candidate) : item.candidate.split("/").at(-1)
  const pct = Math.round(item.similarity * 100)
  return (
    <div style={{ paddingLeft: GAP.xl, paddingRight: GAP.xl, paddingBottom: GAP.md, flexShrink: 0 }}>
      <SectionCard
        compact
        title="Review possible match"
        description={`${left} and ${right} sound ${pct}% alike. ${item.reason} Same work runs keeper rules. Keep both leaves two identities. Dismiss hides this pair.`}
        actions={
          <>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onDecide(item, "same")}>
              Same work
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onDecide(item, "distinct")}>
              Keep both
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDecide(item, "dismiss")}>
              Dismiss
            </Button>
          </>
        }
      >
        {items.length > 1 ? (
          <Txt tone="muted" size="caption">
            {items.length} to review
          </Txt>
        ) : null}
      </SectionCard>
    </div>
  )
}
