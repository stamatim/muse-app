import { type KeyboardEvent, useEffect, useRef } from "react"
import type { InboxTrack, Origin, TagField } from "@muse/contract"

import { Cover } from "./cover.tsx"
import { Button, Kbd } from "./ui.tsx"
import type { TriageState } from "./use-triage.ts"
import { keeperSentence, missingSentence, swapSentence, trackName } from "./words.ts"

const FIELDS: readonly (readonly [string, TagField])[] = [
  ["Title", "title"],
  ["Artist", "artist"],
  ["Album artist", "albumArtist"],
  ["Album", "album"],
  ["Genre", "genres"],
  ["Remixer", "remixer"],
  ["Label", "label"],
  ["Catalog", "catalogNumber"],
  ["ISRC", "isrc"],
  ["Date", "date"],
]

const isNeeded = (track: InboxTrack, label: string): boolean => track.missing.some(({ field }) => field === label)

export const Inspector = ({
  track,
  triage,
  dropping,
}: {
  track: InboxTrack
  triage: TriageState
  dropping: boolean
}) => (
  <aside
    aria-label="Inspector"
    data-track={track.path}
    className="flex w-(--width-aside) shrink-0 flex-col gap-4 overflow-y-auto border-l border-border-default bg-card px-5 py-6"
  >
    <div className="flex items-center gap-3">
      <Cover
        track={track}
        size="full"
        className={`size-16 rounded-lg ${dropping ? "outline-2 outline-offset-2 outline-focus-ring" : ""}`}
      />
      <div className="min-w-0 select-text">
        <div className="text-heading-sm break-words">{track.tags.title ?? track.fileName}</div>
        <div className="text-body-sm break-words text-fg-secondary">{track.tags.artist}</div>
      </div>
    </div>

    {triage.editing ? (
      <TagForm key={track.path} track={track} typed={triage.editing} triage={triage} />
    ) : (
      <Details track={track} triage={triage} />
    )}
  </aside>
)

const Details = ({ track, triage }: { track: InboxTrack; triage: TriageState }) => {
  const { can } = triage
  return (
    <>
      <dl className="flex flex-col text-body-sm">
        {FIELDS.map(([label, field]) => {
          const needed = isNeeded(track, label)
          return (
            <div
              key={field}
              className="grid grid-cols-[84px_minmax(0,1fr)_auto] items-baseline gap-2 border-b border-border-subtle py-1.5 last:border-b-0"
            >
              <dt className="text-fg-tertiary">{label}</dt>
              <dd className={`break-words select-text ${needed ? "text-warning-fg" : ""}`}>
                {track.tags[field] ?? (needed ? "Missing" : "")}
              </dd>
              <dd>
                <OriginChip origin={track.origins[field]} />
              </dd>
            </div>
          )
        })}
        <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-2 border-t border-border-subtle py-1.5">
          <dt className="text-fg-tertiary">Source</dt>
          <dd>{track.source}</dd>
        </div>
      </dl>

      {track.targetName && (
        <div className="flex flex-col gap-1">
          <h3 className="font-mono text-[11px] leading-4 font-medium tracking-[0.04em] text-fg-tertiary uppercase">
            File name
          </h3>
          <p className="rounded-md bg-sunken px-2 py-1.5 font-mono text-caption leading-[18px] break-all select-text">
            {track.targetName}
          </p>
        </div>
      )}

      <p className="text-body-sm text-fg-secondary">
        {track.state === "unplayable"
          ? "Muse can’t decode this file."
          : track.missing.length > 0
            ? `Still needs ${missingSentence(track.missing)}.`
            : track.swap || track.lane === "ready"
              ? "Has every Required field."
              : "Reading the file."}
        {track.state === "read" && triage.isWriter && " Drop or paste an image to change the cover."}
      </p>

      {track.keeper && (
        <p className="text-body-sm text-warning-fg">{track.swap ? swapSentence(track) : keeperSentence(track)}</p>
      )}

      <div className="mt-auto flex flex-col gap-2">
        {track.swap ? (
          <>
            <Button
              variant="primary"
              disabled={!can.resolve}
              onClick={() => triage.resolve("swap")}
              aria-label={`Swap the Keeper for ${trackName(track)}`}
            >
              Swap the Keeper
            </Button>
            <Button
              disabled={!can.resolve}
              onClick={() => triage.resolve("keep")}
              aria-label={`Keep the current file of ${trackName(track)}`}
            >
              Keep the current file
            </Button>
          </>
        ) : (
          <Button
            variant="primary"
            disabled={!can.approve}
            onClick={() => void triage.approve()}
            aria-label={`Approve ${trackName(track)}`}
          >
            Approve <Kbd>↵</Kbd>
          </Button>
        )}
        <Button disabled={!can.edit} onClick={triage.startEditing} aria-label={`Edit the tags of ${trackName(track)}`}>
          Edit tags <Kbd>E</Kbd>
        </Button>
      </div>
    </>
  )
}

const OriginChip = ({ origin }: { origin: Origin | null }) =>
  origin && (
    <span
      title={origin === "You" ? "You set this" : `From ${origin === "File" ? "the file" : origin}`}
      className={`rounded-sm px-1 text-caption ${origin === "You" ? "bg-brand-subtle font-medium text-brand-fg" : "text-fg-tertiary"}`}
    >
      {origin}
    </span>
  )

const TagForm = ({
  track,
  typed,
  triage,
}: {
  track: InboxTrack
  typed: Partial<Record<TagField, string>>
  triage: TriageState
}) => {
  const form = useRef<HTMLFormElement>(null)
  const [firstLabel] = FIELDS.find(([label]) => isNeeded(track, label)) ?? FIELDS[0]!
  const first = useRef<HTMLInputElement>(null)

  // Once: what is missing changes while editing, but the caret stays where it is.
  useEffect(() => {
    first.current?.focus()
    first.current?.select()
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return
    event.preventDefault()
    triage.cancel()
  }

  return (
    <form
      ref={form}
      aria-label={`Tags of ${trackName(track)}`}
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault()
        void triage.save()
      }}
      className="flex flex-1 flex-col gap-4"
    >
      <div className="flex flex-col gap-1.5 text-body-sm">
        {FIELDS.map(([label, field]) => (
          <label key={field} className="grid grid-cols-[84px_minmax(0,1fr)] items-center gap-2">
            <span className={isNeeded(track, label) ? "text-warning-fg" : "text-fg-tertiary"}>{label}</span>
            <input
              ref={label === firstLabel ? first : undefined}
              value={typed[field] ?? track.tags[field] ?? ""}
              onChange={(event) => triage.type(field, event.target.value)}
              placeholder={field === "date" ? "YYYY-MM-DD" : undefined}
              maxLength={500}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="h-(--control-sm) min-w-0 rounded-md bg-card px-2 text-fg-primary shadow-[inset_0_0_0_1px_var(--border-control)] placeholder:text-fg-tertiary focus-visible:-outline-offset-1"
            />
          </label>
        ))}
      </div>
      <p className="text-body-sm text-fg-secondary">
        What you type is kept, whatever the file or a catalog says later.
      </p>
      <div className="mt-auto flex flex-col gap-2">
        <Button variant="primary" type="submit" disabled={triage.busy}>
          Save <Kbd>↵</Kbd>
        </Button>
        <Button disabled={triage.busy} onClick={triage.cancel}>
          Cancel <Kbd>esc</Kbd>
        </Button>
      </div>
    </form>
  )
}
