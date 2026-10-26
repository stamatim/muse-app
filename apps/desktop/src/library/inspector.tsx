import {
  formatQualityBadge,
  formatSource,
  trackArtistLine,
  trackTitle,
  type KeyNotation,
  type SchemaField,
  type TrackRecord,
} from "@muse/domain"

import { Button } from "../components/ui/button.tsx"
import { CoverArt } from "../components/ui/cover-art.tsx"
import { EmptyState } from "../components/ui/empty-state.tsx"
import { TextField } from "../components/ui/field.tsx"
import { IconButton } from "../components/ui/icon-button.tsx"
import { QualityBadge } from "../components/ui/quality-badge.tsx"
import { SectionCard } from "../components/ui/section-card.tsx"
import { Container } from "../components/ui/container.tsx"
import { HStack, VStack } from "../components/ui/stack.tsx"
import { Toggle } from "../components/ui/toggle.tsx"
import { Txt } from "../components/ui/txt.tsx"
import { dirtyConfirmDetail, dirtyConfirmTitle, inspectorDraftDirty, type PendingDirty } from "../dirty-guard.ts"
import { inspectorShortcutLabel } from "../empty-copy.ts"
import { hitBox } from "../hit.ts"
import { GAP } from "../layout.ts"
import { scrollY } from "../scroll.ts"
import { color, measure, radius, stroke } from "../theme.ts"
import { bulkTrashDetail, bulkTrashTitle } from "../track-actions.ts"
import type { PendingTrash } from "../trash-confirm.ts"
import { TAG_FIELDS, type TagDraft } from "./types.ts"

export function InspectorToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <IconButton
      name="panel"
      label={inspectorShortcutLabel(open)}
      tone={open ? "active" : "ghost"}
      expanded={open}
      selected={open}
      onClick={onToggle}
    />
  )
}

export function Inspector({
  open,
  width,
  selected,
  tags,
  setTags,
  fields,
  setFields,
  bpm,
  setBpm,
  musicalKey,
  setMusicalKey,
  keyNotation,
  schema,
  coverSrc,
  coverLoading,
  coverPath,
  setCoverPath,
  busy,
  playing,
  onPlay,
  onSave,
  onSaveLibraryFields,
  onProcessed,
  onDj,
  trashAsk,
  onAskTrash,
  onCancelTrash,
  onConfirmTrash,
  onTyping,
  coverHint,
  dirtyAsk,
  onBrowseCover,
  onDropCover,
  onDirtySave,
  onDirtyDiscard,
  onDirtyStay,
}: {
  open: boolean
  width: number
  selected: TrackRecord | null
  tags: TagDraft
  setTags: (tags: TagDraft) => void
  fields: Record<string, string>
  setFields: (fields: Record<string, string>) => void
  bpm: string
  setBpm: (value: string) => void
  musicalKey: string
  setMusicalKey: (value: string) => void
  keyNotation: KeyNotation
  schema: SchemaField[]
  onTyping: (focused: boolean) => void
  coverSrc: string | null
  coverLoading?: boolean
  coverPath: string
  setCoverPath: (value: string) => void
  coverHint: string | null
  busy: boolean
  playing: boolean
  onPlay: () => void
  onSave: () => void
  onSaveLibraryFields: () => void
  onProcessed: () => void
  onDj: (on: boolean) => void
  trashAsk: PendingTrash | null
  onAskTrash: () => void
  onCancelTrash: () => void
  onConfirmTrash: () => void
  dirtyAsk: PendingDirty | null
  onBrowseCover: () => void
  onDropCover: (path: string) => void
  onDirtySave: () => void
  onDirtyDiscard: () => void
  onDirtyStay: () => void
}) {
  if (!open) return null

  const source = selected ? formatSource(selected.source) : ""
  const quality = selected ? formatQualityBadge(selected) : ""
  const tagsDirty = inspectorDraftDirty(selected, tags, fields, coverPath)

  return (
    <Container
      kind="compact"
      titlebar
      style={{
        width,
        flexShrink: 0,
        height: "100%",
        borderWidth: stroke.hairline,
        borderColor: color.sidebarBorder,
        paddingBottom: GAP.lg,
        ...scrollY,
      }}
    >
      {!selected ? (
        <EmptyState
          title="No track selected"
          detail="Click a row, or use the arrows. Inspector follows the last click."
        />
      ) : (
        <>
          {dirtyAsk ? (
            <SectionCard
              compact
              title={dirtyConfirmTitle(dirtyAsk.title)}
              description={dirtyConfirmDetail()}
              actions={
                <>
                  <Button size="sm" variant="ghost" onClick={onDirtyStay}>
                    Keep editing
                  </Button>
                  <Button size="sm" variant="outline" onClick={onDirtyDiscard}>
                    Discard
                  </Button>
                  <Button size="sm" onClick={onDirtySave}>
                    Save tags
                  </Button>
                </>
              }
            />
          ) : null}
          <VStack gap="sm" style={{ paddingTop: GAP.xs }}>
            <div
              testId="cover-drop"
              onClick={onBrowseCover}
              style={hitBox}
              onAuxClick={(event) => {
                const path =
                  (event as { paths?: string[] }).paths?.[0] ?? (event as { files?: string[] }).files?.[0] ?? ""
                if (path) onDropCover(path)
              }}
            >
              <CoverArt
                src={coverPath.trim() || coverSrc}
                loading={!coverPath.trim() && coverLoading}
                size={measure.cover}
                radius={radius.lg}
              />
            </div>
            <Txt size="title" weight="semibold" truncate>
              {trackTitle(selected)}
            </Txt>
            {trackArtistLine(selected) ? (
              <Txt tone="muted" size="caption" truncate>
                {trackArtistLine(selected)}
              </Txt>
            ) : null}
            <HStack gap="sm">
              {source ? (
                <Txt tone="muted" size="micro">
                  {source}
                </Txt>
              ) : null}
              {selected.format ? (
                <Txt tone="muted" size="micro">
                  {selected.format.toUpperCase()}
                </Txt>
              ) : null}
              <QualityBadge label={quality} />
            </HStack>
          </VStack>
          <SectionCard
            compact
            title="Tags"
            description="Written back to the file. Identity stays in this vault."
            actions={
              <>
                {tagsDirty ? (
                  <Txt tone="muted" size="micro">
                    Unsaved
                  </Txt>
                ) : null}
                <Button testId="save-tags" disabled={busy} onClick={onSave}>
                  Save tags
                </Button>
              </>
            }
          >
            {TAG_FIELDS.map(([key, label]) => (
              <TextField
                key={key}
                label={label}
                value={tags[key]}
                onChange={(value) => setTags({ ...tags, [key]: value })}
                onFocusChange={onTyping}
              />
            ))}
            {schema.map((field) => (
              <TextField
                key={field.key}
                label={field.label}
                value={fields[field.key] ?? ""}
                onChange={(value) => setFields({ ...fields, [field.key]: value })}
                onFocusChange={onTyping}
              />
            ))}
            <HStack gap="sm" align="end">
              <div style={{ flexGrow: 1 }}>
                <TextField
                  label="Cover file"
                  value={coverPath}
                  onChange={setCoverPath}
                  placeholder="/path/to/art.jpg"
                  onFocusChange={onTyping}
                />
              </div>
              <Button variant="outline" disabled={busy} onClick={onBrowseCover}>
                Browse
              </Button>
            </HStack>
            {coverHint ? (
              <Txt tone="muted" size="caption">
                {coverHint}
              </Txt>
            ) : (
              <Txt tone="muted" size="caption">
                Browse or type a path. Drop an image onto the cover.
              </Txt>
            )}
          </SectionCard>
          <SectionCard
            compact
            title="BPM & key"
            description="Saved in this vault. Muse does not write these back to the file."
          >
            <TextField
              label="BPM"
              value={bpm}
              placeholder="128"
              onChange={setBpm}
              onSubmit={onSaveLibraryFields}
              onFocusChange={(focused) => {
                onTyping(focused)
                if (!focused) onSaveLibraryFields()
              }}
            />
            <TextField
              label={keyNotation === "musical" ? "Key" : "Key (Camelot)"}
              value={musicalKey}
              placeholder={keyNotation === "musical" ? "Am" : "8A"}
              onChange={setMusicalKey}
              onSubmit={onSaveLibraryFields}
              onFocusChange={(focused) => {
                onTyping(focused)
                if (!focused) onSaveLibraryFields()
              }}
            />
          </SectionCard>
          <SectionCard compact title="Playback" description="Play this file or move it to the next room.">
            <HStack gap="sm">
              <Button grow disabled={!selected.playable} variant="outline" onClick={onPlay}>
                {playing ? "Pause" : "Play"}
              </Button>
              {!selected.processed ? (
                <Button grow variant="outline" disabled={busy || !selected.playable} onClick={onProcessed}>
                  Mark processed
                </Button>
              ) : null}
            </HStack>
            {selected.processed ? (
              <Toggle on={selected.room === "dj"} disabled={busy} label="DJ library" onChange={onDj} />
            ) : null}
          </SectionCard>
          <SectionCard
            compact
            title={
              trashAsk?.path === selected.path
                ? bulkTrashTitle(trashAsk.paths.length, selected.path.split("/").at(-1))
                : "Move to Trash"
            }
            description={
              trashAsk?.path === selected.path
                ? bulkTrashDetail(trashAsk.paths.length)
                : "For a file you judge unplayable. It goes to the Trash after you confirm — Muse never deletes it permanently."
            }
            actions={
              trashAsk?.path === selected.path ? (
                <>
                  <Button variant="outline" disabled={busy} onClick={onCancelTrash}>
                    {trashAsk.paths.length === 1 ? "Keep file" : "Keep files"}
                  </Button>
                  <Button variant="destructive" disabled={busy} onClick={onConfirmTrash}>
                    Move to Trash
                  </Button>
                </>
              ) : (
                <Button variant="destructive" disabled={busy} onClick={onAskTrash}>
                  Move to Trash…
                </Button>
              )
            }
          />
          <Txt tone="secondary" size="micro" mono>
            Identity · {selected.identity.slice(0, 16)}
          </Txt>
        </>
      )}
    </Container>
  )
}
