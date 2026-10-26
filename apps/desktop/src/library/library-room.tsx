import type { KeyNotation, NearMissDecision, NearMissRecord, TrackRecord, TrackSort } from "@muse/domain"

import { Divider } from "../components/ui/divider.tsx"
import { ResizeHandle } from "../components/ui/resize-handle.tsx"
import type { ActionPhase } from "../action-state.ts"
import type { PendingDirty } from "../dirty-guard.ts"
import type { Selection } from "../list-selection.ts"
import { paneColumn } from "../scroll.ts"
import type { PendingTrash } from "../trash-confirm.ts"
import { Inspector } from "./inspector.tsx"
import { LibraryHeader } from "./library-header.tsx"
import { TrackColumnHeader, TrackList } from "./track-list.tsx"
import type { TagDraft } from "./types.ts"
import type { View } from "./types.ts"

export function LibraryRoom({
  view,
  inspectorOpen,
  inspectorWidth,
  onToggleInspector,
  onInspectorDragStart,
  onInspectorStep,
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
  query,
  tracks,
  selection,
  listStart,
  nowPlaying,
  isPlaying,
  keyboardNav,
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
  selected,
  tags,
  setTags,
  fields,
  setFields,
  bpm,
  setBpm,
  musicalKey,
  setMusicalKey,
  schema,
  coverPath,
  setCoverPath,
  coverHint,
  dirtyAsk,
  trashAsk,
  onBrowseCover,
  onDropCover,
  onSave,
  onSaveLibraryFields,
  onProcessed,
  onDj,
  onAskTrash,
  onCancelTrash,
  onConfirmTrash,
  onDirtySave,
  onDirtyDiscard,
  onDirtyStay,
}: {
  view: Exclude<View, "settings">
  inspectorOpen: boolean
  inspectorWidth: number
  onToggleInspector: () => void
  onInspectorDragStart: (x: number) => void
  onInspectorStep: (deltaX: number) => void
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
  query: string
  tracks: TrackRecord[]
  selection: Selection
  listStart: number
  nowPlaying: string | null
  isPlaying: boolean
  keyboardNav: boolean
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
  selected: TrackRecord | null
  tags: TagDraft
  setTags: (tags: TagDraft) => void
  fields: Record<string, string>
  setFields: (fields: Record<string, string>) => void
  bpm: string
  setBpm: (value: string) => void
  musicalKey: string
  setMusicalKey: (value: string) => void
  schema: import("@muse/domain").SchemaField[]
  coverPath: string
  setCoverPath: (value: string) => void
  coverHint: string | null
  dirtyAsk: PendingDirty | null
  trashAsk: PendingTrash | null
  onBrowseCover: () => void
  onDropCover: (path: string) => void
  onSave: () => void
  onSaveLibraryFields: () => void
  onProcessed: () => void
  onDj: (on: boolean) => void
  onAskTrash: () => void
  onCancelTrash: () => void
  onConfirmTrash: () => void
  onDirtySave: () => void
  onDirtyDiscard: () => void
  onDirtyStay: () => void
}) {
  return (
    <div style={{ ...paneColumn, flexDirection: "row" }}>
      <div style={paneColumn}>
        <LibraryHeader
          view={view}
          inspectorOpen={inspectorOpen}
          onToggleInspector={onToggleInspector}
          sortBy={sortBy}
          sortDir={sortDir}
          sortOpen={sortOpen}
          onOpenChange={onOpenChange}
          onSortBy={onSortBy}
          onSortDir={onSortDir}
          searchDraft={searchDraft}
          onSearchDraft={onSearchDraft}
          onTyping={onTyping}
          busy={busy}
          onRebuild={onRebuild}
          onIdentify={onIdentify}
          ingestUrl={ingestUrl}
          onIngestUrl={onIngestUrl}
          downloadPhase={downloadPhase}
          onDownload={onDownload}
          reviews={reviews}
          lookupReview={lookupReview}
          onDecideReview={onDecideReview}
        />
        <Divider />
        <TrackColumnHeader />
        <TrackList
          view={view}
          query={query}
          tracks={tracks}
          selection={selection}
          listStart={listStart}
          nowPlaying={nowPlaying}
          isPlaying={isPlaying}
          keyboardNav={keyboardNav}
          busy={busy}
          compactBar={compactBar}
          coverFor={coverFor}
          coverPending={coverPending}
          keyNotation={keyNotation}
          onClearSearch={onClearSearch}
          onPlayNext={onPlayNext}
          onAddQueue={onAddQueue}
          onMore={onMore}
          onTrash={onTrash}
          onClearSelection={onClearSelection}
          onVisibleRange={onVisibleRange}
          onSelect={onSelect}
          onPlay={onPlay}
          onMenu={onMenu}
        />
      </div>
      {inspectorOpen ? (
        <ResizeHandle label="Resize inspector" onDragStart={onInspectorDragStart} onStep={onInspectorStep} />
      ) : null}
      <Inspector
        open={inspectorOpen}
        width={inspectorWidth}
        selected={selected}
        tags={tags}
        setTags={setTags}
        fields={fields}
        setFields={setFields}
        bpm={bpm}
        setBpm={setBpm}
        musicalKey={musicalKey}
        setMusicalKey={setMusicalKey}
        keyNotation={keyNotation}
        schema={schema}
        onTyping={onTyping}
        coverSrc={coverFor(selected?.path)}
        coverLoading={coverPending(selected?.path)}
        coverPath={coverPath}
        setCoverPath={setCoverPath}
        busy={busy}
        playing={selected?.path === nowPlaying && isPlaying}
        onPlay={() => selected?.playable && onPlay(selected.path)}
        coverHint={coverHint}
        dirtyAsk={dirtyAsk}
        onBrowseCover={onBrowseCover}
        onDropCover={onDropCover}
        onSave={onSave}
        onSaveLibraryFields={onSaveLibraryFields}
        onProcessed={onProcessed}
        onDj={onDj}
        trashAsk={trashAsk}
        onAskTrash={onAskTrash}
        onCancelTrash={onCancelTrash}
        onConfirmTrash={onConfirmTrash}
        onDirtySave={onDirtySave}
        onDirtyDiscard={onDirtyDiscard}
        onDirtyStay={onDirtyStay}
      />
    </div>
  )
}
