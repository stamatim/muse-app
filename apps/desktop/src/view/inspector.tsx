import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react"
import { type InboxTrack, MAX_TAG_LENGTH, type Origin, type TagField, type TagValue } from "@muse/contract"

import { ConflictButtons, ConflictDifferences } from "./conflict.tsx"
import { Cover } from "./cover.tsx"
import { GenreField, GenreMapping } from "./genres.tsx"
import { Button, inputClass, Kbd } from "./ui.tsx"
import type { TriageState } from "./use-triage.ts"
import {
  candidateDetail,
  conflictSentence,
  declineLabel,
  FIELD_NAMES,
  keeperSentence,
  matchText,
  spotifyText,
  missingSentence,
  swapSentence,
  versionSentence,
  trackName,
} from "./words.ts"

const FIELDS = (Object.entries(FIELD_NAMES) as [TagField, string][]).map(([field, label]) => [label, field] as const)

const isNeeded = (track: InboxTrack, label: string): boolean => track.missing.some(({ field }) => field === label)

export const Inspector = ({
  track,
  triage,
  dropping,
  onSettings,
}: {
  track: InboxTrack
  triage: TriageState
  dropping: boolean
  onSettings: () => void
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
        {track.coverOrigin && (
          <div className="text-caption text-fg-tertiary">
            Cover <OriginChip origin={track.coverOrigin} />
          </div>
        )}
      </div>
    </div>

    {triage.editing ? (
      <TagForm
        key={track.path}
        track={track}
        typed={triage.editing}
        busy={triage.busy}
        onType={triage.type}
        onSave={() => void triage.save()}
        onCancel={triage.cancel}
      />
    ) : (
      <Details track={track} triage={triage} onSettings={onSettings} />
    )}
  </aside>
)

/** Each tag with its Origin, what the other Origins say, and the track's Source. */
export const FieldRows = ({
  track,
  canUse,
  onUse,
  children,
}: {
  track: InboxTrack
  /** Whether another Origin's value can be chosen. */
  canUse: boolean
  onUse: (field: TagField, origin: Origin) => void
  children?: ReactNode
}) => (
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
          {track.others[field].length > 0 && (
            <dd className="col-span-2 col-start-2 flex flex-col items-start gap-1">
              {track.others[field].map((other) => (
                <Other
                  key={other.origin}
                  label={label}
                  other={other}
                  disabled={!canUse}
                  onUse={() => onUse(field, other.origin)}
                />
              ))}
            </dd>
          )}
        </div>
      )
    })}
    <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-2 border-t border-border-subtle py-1.5">
      <dt className="text-fg-tertiary">Source</dt>
      <dd>{track.source}</dd>
    </div>
    {children}
  </dl>
)

const Details = ({ track, triage, onSettings }: { track: InboxTrack; triage: TriageState; onSettings: () => void }) => {
  const { can } = triage
  return (
    <>
      <FieldRows track={track} canUse={can.edit} onUse={triage.takeValue}>
        {matchText(track) && (
          <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-2 border-t border-border-subtle py-1.5">
            <dt className="text-fg-tertiary">Beatport</dt>
            <dd>{matchText(track)}</dd>
          </div>
        )}
        {spotifyText(track) && (
          <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-2 border-t border-border-subtle py-1.5">
            <dt className="text-fg-tertiary">Spotify</dt>
            <dd>{spotifyText(track)}</dd>
          </div>
        )}
      </FieldRows>

      {track.unmappedGenre && (
        <GenreMapping beatport={track.unmappedGenre} onProblem={triage.say} onSettings={onSettings} />
      )}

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
            : track.state === "read"
              ? "Has every Required field."
              : "Reading the file."}
        {track.state === "read" && triage.isWriter && " Drop or paste an image to change the cover."}
      </p>

      {track.version ? (
        <p className="text-body-sm text-warning-fg">{versionSentence(track)}</p>
      ) : (
        track.keeper && (
          <p className="text-body-sm text-warning-fg">{track.swap ? swapSentence(track) : keeperSentence(track)}</p>
        )
      )}
      {track.conflict && (
        <div className="flex flex-col gap-1">
          <p className="text-body-sm text-warning-fg">{conflictSentence(track.conflict)}</p>
          <ConflictDifferences conflict={track.conflict} />
        </div>
      )}

      {track.match?.state === "pick" && (
        <div className="flex flex-col gap-2">
          {track.match.candidates.map((candidate, i) => (
            <button
              key={candidate.id}
              type="button"
              disabled={!can.pick}
              onClick={() => triage.pickMatch(i + 1)}
              className="flex items-baseline gap-2 rounded-lg bg-component px-3 py-2 text-left text-body-sm transition-colors duration-(--duration-fast) hover:bg-component-hover disabled:text-fg-disabled"
            >
              <Kbd>{String(i + 1)}</Kbd>
              <span className="min-w-0">
                <span className="block break-words">
                  {candidate.artist} - {candidate.title}
                </span>
                <span className="block text-caption text-fg-secondary tabular-nums">{candidateDetail(candidate)}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {triage.searching !== null && <SearchForm key={track.path} text={triage.searching} triage={triage} />}

      <div className="mt-auto flex flex-col gap-2">
        {track.match && triage.searching === null && (
          <Button disabled={!can.search} onClick={triage.startSearch}>
            {track.match.state === "matched" ? "Find another match" : "Search Beatport"} <Kbd>F</Kbd>
          </Button>
        )}
        {declineLabel(track) && (
          <Button disabled={!can.decline} onClick={triage.decline}>
            {declineLabel(track)} <Kbd>0</Kbd>
          </Button>
        )}
        {track.state === "unplayable" ? (
          <Button
            variant="primary"
            disabled={!can.trash}
            onClick={() => triage.askTrash()}
            aria-label={`Move ${track.fileName} to the Trash…`}
          >
            Move to Trash… <Kbd>⌘⌫</Kbd>
          </Button>
        ) : track.conflict ? (
          <ConflictButtons conflict={track.conflict} disabled={!can.settle} onKeep={triage.resolveConflict} />
        ) : track.version ? (
          <>
            <Button
              variant="primary"
              disabled={!can.version}
              onClick={() => triage.resolveVersion("link")}
              aria-label={`Link ${trackName(track)} as a new Version`}
            >
              Link as a new Version
            </Button>
            <Button
              disabled={!can.version}
              onClick={() => triage.resolveVersion("separate")}
              aria-label={`Keep ${trackName(track)} apart`}
            >
              Keep apart
            </Button>
          </>
        ) : track.swap ? (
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

/** What another Origin says. Choosing it makes it the value. */
const Other = ({
  label,
  other: { origin, value },
  disabled,
  onUse,
}: {
  label: string
  other: TagValue
  disabled: boolean
  onUse: () => void
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onUse}
    aria-label={`Use ${label} from ${origin === "File" ? "the file" : origin}: ${value}`}
    className="max-w-full rounded-sm text-left text-caption break-words text-fg-tertiary transition-colors duration-(--duration-fast) hover:text-fg-primary disabled:text-fg-disabled"
  >
    {origin}: {value}
  </button>
)

const SearchForm = ({ text, triage }: { text: string; triage: TriageState }) => {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.select(), [])
  return (
    <form
      aria-label="Search Beatport"
      onSubmit={(event) => {
        event.preventDefault()
        void triage.search()
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return
        event.preventDefault()
        triage.stopSearch()
      }}
      className="flex flex-col gap-2"
    >
      <input
        ref={input}
        autoFocus
        aria-label="Artist and title"
        value={text}
        onChange={(event) => triage.typeSearch(event.target.value)}
        maxLength={MAX_TAG_LENGTH}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className={inputClass}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="primary" disabled={triage.busy || !text.trim()}>
          Search <Kbd>↵</Kbd>
        </Button>
        <Button size="sm" disabled={triage.busy} onClick={triage.stopSearch}>
          Cancel <Kbd>esc</Kbd>
        </Button>
      </div>
    </form>
  )
}

export const OriginChip = ({ origin }: { origin: Origin | null }) =>
  origin && (
    <span
      title={origin === "You" ? "You set this" : `From ${origin === "File" ? "the file" : origin}`}
      className={`rounded-sm px-1 text-caption ${origin === "You" ? "bg-brand-subtle font-medium text-brand-fg" : "text-fg-tertiary"}`}
    >
      {origin}
    </span>
  )

/** The tags being typed. Escape cancels, Enter saves. */
export const TagForm = ({
  track,
  typed,
  busy,
  onType,
  onSave,
  onCancel,
}: {
  track: InboxTrack
  typed: Partial<Record<TagField, string>>
  busy: boolean
  onType: (field: TagField, text: string) => void
  onSave: () => void
  onCancel: () => void
}) => {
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
    onCancel()
  }

  return (
    <form
      aria-label={`Tags of ${trackName(track)}`}
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault()
        onSave()
      }}
      className="flex flex-1 flex-col gap-4"
    >
      <div className="flex flex-col gap-1.5 text-body-sm">
        {FIELDS.map(([label, field]) => (
          <label key={field} className="grid grid-cols-[84px_minmax(0,1fr)] items-center gap-2">
            <span className={isNeeded(track, label) ? "text-warning-fg" : "text-fg-tertiary"}>{label}</span>
            {field === "genres" ? (
              <GenreField value={typed[field] ?? track.tags[field] ?? ""} onChange={(genre) => onType(field, genre)} />
            ) : (
              <input
                ref={label === firstLabel ? first : undefined}
                value={typed[field] ?? track.tags[field] ?? ""}
                onChange={(event) => onType(field, event.target.value)}
                placeholder={field === "date" ? "YYYY-MM-DD" : undefined}
                maxLength={MAX_TAG_LENGTH}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className={inputClass}
              />
            )}
          </label>
        ))}
      </div>
      <p className="text-body-sm text-fg-secondary">
        What you type is kept, whatever the file or a catalog says later.
      </p>
      <div className="mt-auto flex flex-col gap-2">
        <Button variant="primary" type="submit" disabled={busy}>
          Save <Kbd>↵</Kbd>
        </Button>
        <Button disabled={busy} onClick={onCancel}>
          Cancel <Kbd>esc</Kbd>
        </Button>
      </div>
    </form>
  )
}
