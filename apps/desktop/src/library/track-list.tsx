import type { KeyNotation, TrackRecord } from "@muse/domain"

import { a11y } from "../a11y.ts"
import { Button } from "../components/ui/button.tsx"
import { EmptyState } from "../components/ui/empty-state.tsx"
import { SELECTION_BAR_FULL_MIN, SelectionBar } from "../components/ui/selection-bar.tsx"
import { HStack } from "../components/ui/stack.tsx"
import { Txt } from "../components/ui/txt.tsx"
import { roomEmptyDetail, roomEmptyTitle, searchEmptyDetail, searchEmptyTitle } from "../empty-copy.ts"
import { clickModsFromEvent, clickSelect, isSelected, type Selection } from "../list-selection.ts"
import { EDGE_INSET } from "../layout.ts"
import { measure } from "../theme.ts"
import { leavingDirtyTrack } from "../dirty-guard.ts"
import { prefetchListStart, windowEnd } from "./track-query.ts"
import { TrackRow } from "./track-row.tsx"
import { QUALITY_GUTTER, ROW_TRAIL, type View } from "./types.ts"

export function TrackColumnHeader() {
  return (
    <HStack
      gap="md"
      style={{
        height: measure.controlSm,
        minHeight: measure.controlSm,
        maxHeight: measure.controlSm,
        paddingLeft: EDGE_INSET,
        paddingRight: EDGE_INSET,
        flexShrink: 0,
      }}
    >
      <div style={{ width: measure.thumb, flexShrink: 0 }} />
      <Txt tone="muted" size="micro" style={{ flexGrow: 1 }}>
        Name
      </Txt>
      <Txt tone="muted" size="micro" style={{ width: measure.bpmCol, flexShrink: 0 }}>
        BPM
      </Txt>
      <Txt tone="muted" size="micro" style={{ width: measure.keyCol, flexShrink: 0 }}>
        Key
      </Txt>
      <Txt tone="muted" size="micro" style={{ width: measure.durationCol, flexShrink: 0 }}>
        Time
      </Txt>
      <div style={{ width: QUALITY_GUTTER, flexShrink: 0 }} />
      <Txt tone="muted" size="micro" style={{ width: measure.badgeCol, flexShrink: 0 }}>
        Quality
      </Txt>
      <div style={{ width: measure.iconSm, flexShrink: 0 }} />
      <div style={{ width: ROW_TRAIL, flexShrink: 0 }} />
    </HStack>
  )
}

export function TrackList({
  view,
  query,
  tracks,
  selection,
  listStart,
  nowPlaying,
  isPlaying,
  keyboardNav,
  busy,
  compactBar,
  coverFor,
  coverPending,
  keyNotation,
  onClearSearch,
  onPlayNext,
  onAddQueue,
  onMore,
  onTrash,
  onClearSelection,
  onVisibleRange,
  onSelect,
  onPlay,
  onMenu,
}: {
  view: Exclude<View, "settings">
  query: string
  tracks: TrackRecord[]
  selection: Selection
  listStart: number
  nowPlaying: string | null
  isPlaying: boolean
  keyboardNav: boolean
  busy: boolean
  compactBar: boolean
  coverFor: (path: string | null | undefined) => string | null
  coverPending: (path: string | null | undefined) => boolean
  keyNotation: KeyNotation
  onClearSearch: () => void
  onPlayNext: () => void
  onAddQueue: () => void
  onMore: (event?: { x?: number; y?: number }) => void
  onTrash: () => void
  onClearSelection: () => void
  onVisibleRange: (startIndex: number) => void
  onSelect: (next: Selection) => void
  onPlay: (path: string) => void
  onMenu: (path: string, x: number, y: number, next: Selection) => void
}) {
  const end = windowEnd(tracks.length, listStart)
  const orderedPaths = tracks.map((track) => track.path)
  return (
    <>
      <SelectionBar
        count={selection.paths.length}
        busy={busy}
        compact={compactBar}
        onPlayNext={onPlayNext}
        onAddQueue={onAddQueue}
        onMore={onMore}
        onTrash={onTrash}
        onClear={onClearSelection}
      />

      {tracks.length === 0 ? (
        query.trim() ? (
          <EmptyState
            title={searchEmptyTitle(query)}
            detail={searchEmptyDetail()}
            action={
              <Button variant="outline" size="sm" onClick={onClearSearch}>
                Clear search
              </Button>
            }
          />
        ) : (
          <EmptyState title={roomEmptyTitle(view)} detail={roomEmptyDetail(view)} />
        )
      ) : (
        <virtual-list
          {...a11y({ role: "listbox", "aria-label": "Tracks" })}
          itemCount={tracks.length}
          windowStart={listStart}
          estimatedItemHeight={measure.row}
          style={{ flexGrow: 1, minHeight: 0, width: "100%" }}
          onVisibleRange={(event) => onVisibleRange(prefetchListStart(event.startIndex ?? 0))}
        >
          {tracks.slice(listStart, end).map((track, offset) => (
            <TrackRow
              key={track.path}
              track={track}
              index={listStart + offset}
              selected={isSelected(selection, track.path)}
              focused={track.path === selection.focus}
              ring={keyboardNav && track.path === selection.focus}
              playing={track.path === nowPlaying && isPlaying}
              coverSrc={coverFor(track.path)}
              coverLoading={coverPending(track.path)}
              keyNotation={keyNotation}
              onSelect={(event) => {
                onSelect(clickSelect(orderedPaths, selection, track.path, clickModsFromEvent(event)))
              }}
              onPlay={() => track.playable && onPlay(track.path)}
              onMenu={(x, y) => {
                const next = isSelected(selection, track.path)
                  ? { ...selection, focus: track.path }
                  : clickSelect(orderedPaths, selection, track.path, { toggle: false, range: false })
                onMenu(track.path, x, y, next)
              }}
            />
          ))}
        </virtual-list>
      )}
    </>
  )
}

export const menuAfterSelect = (tagsDirty: boolean, selectedPath: string | null, nextAnchor: string | null): boolean =>
  !leavingDirtyTrack(tagsDirty, selectedPath, nextAnchor)

export { SELECTION_BAR_FULL_MIN }
