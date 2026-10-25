import type { NearMissDecision, NearMissRecord, TrackRecord, TrackSort } from "@muse/domain"

import { actionLabel, type ActionPhase } from "../action-state.ts"
import { Button } from "../components/ui/button.tsx"
import { SearchField, TextField } from "../components/ui/field.tsx"
import { SortMenu } from "../components/ui/sort-menu.tsx"
import { Container } from "../components/ui/container.tsx"
import { HStack } from "../components/ui/stack.tsx"
import { Txt } from "../components/ui/txt.tsx"
import { ingestUrlHint } from "../empty-copy.ts"
import { ingestUrlLooksValid } from "../track-actions.ts"
import { InspectorToggle } from "./inspector.tsx"
import { NearMissReview } from "./near-miss-review.tsx"
import { roomCaption } from "./room-caption.ts"
import { canIngestUrl } from "./settings-paths.ts"
import { VIEWS, type View } from "./types.ts"

export function LibraryHeader({
  view,
  inspectorOpen,
  onToggleInspector,
  sortBy,
  sortDir,
  sortOpen,
  onOpenChange,
  onSortBy,
  onSortDir,
  searchDraft,
  onSearchDraft,
  onTyping,
  busy,
  onRebuild,
  onIdentify,
  ingestUrl,
  onIngestUrl,
  downloadPhase,
  onDownload,
  reviews,
  lookupReview,
  onDecideReview,
}: {
  view: Exclude<View, "settings">
  inspectorOpen: boolean
  onToggleInspector: () => void
  sortBy: TrackSort
  sortDir: "asc" | "desc"
  sortOpen: boolean
  onOpenChange: (open: boolean) => void
  onSortBy: (value: TrackSort) => void
  onSortDir: (value: "asc" | "desc") => void
  searchDraft: string
  onSearchDraft: (value: string) => void
  onTyping: (focused: boolean) => void
  busy: boolean
  onRebuild: () => void
  onIdentify: () => void
  ingestUrl: string
  onIngestUrl: (value: string) => void
  downloadPhase: ActionPhase
  onDownload: () => void
  reviews: NearMissRecord[]
  lookupReview: (path: string) => TrackRecord | null
  onDecideReview: (item: NearMissRecord, decision: NearMissDecision) => void
}) {
  return (
    <>
      <Container kind="pane" style={{ flexShrink: 0 }}>
        <HStack gap="md">
          <InspectorToggle open={inspectorOpen} onToggle={onToggleInspector} />
          <Txt size="heading" weight="semibold" style={{ flexGrow: 1 }}>
            {VIEWS.find((entry) => entry.id === view)?.label}
          </Txt>
          <SortMenu
            sortBy={sortBy}
            sortDir={sortDir}
            open={sortOpen}
            onOpenChange={onOpenChange}
            onSortBy={onSortBy}
            onSortDir={onSortDir}
          />
        </HStack>
        <HStack gap="sm" align="end">
          <SearchField
            value={searchDraft}
            placeholder="Title, artist, album"
            onFocusChange={onTyping}
            onChange={onSearchDraft}
          />
          <Button variant="outline" disabled={busy} onClick={onRebuild}>
            Rebuild
          </Button>
          {view === "inbox" ? (
            <Button disabled={busy} onClick={onIdentify}>
              Identify
            </Button>
          ) : null}
        </HStack>
        {view === "inbox" ? (
          <HStack gap="sm" align="end">
            <div style={{ flexGrow: 1 }}>
              <TextField
                label="Ingest URL"
                value={ingestUrl}
                placeholder="yt-dlp / SoundCloud URL"
                onChange={onIngestUrl}
                onSubmit={() => {
                  if (canIngestUrl(ingestUrl, busy, downloadPhase)) onDownload()
                }}
                onFocusChange={onTyping}
              />
            </div>
            {/* Identify is the room's one filled action; Download is secondary. */}
            <Button
              variant="outline"
              disabled={!canIngestUrl(ingestUrl, busy, downloadPhase)}
              onClick={onDownload}
            >
              {actionLabel(downloadPhase)}
            </Button>
          </HStack>
        ) : null}
        {view === "inbox" && ingestUrl.trim() && !ingestUrlLooksValid(ingestUrl) ? (
          <Txt tone="muted" size="caption">
            {ingestUrlHint()}
          </Txt>
        ) : (
          <Txt tone="muted" size="caption">
            {roomCaption(view)}
          </Txt>
        )}
      </Container>
      {view === "inbox" && reviews.length > 0 ? (
        <NearMissReview items={reviews} lookup={lookupReview} busy={busy} onDecide={onDecideReview} />
      ) : null}
    </>
  )
}
