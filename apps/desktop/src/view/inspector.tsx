import type { InboxTrack } from "@muse/contract"

import { Cover } from "./cover.tsx"
import { Button, Kbd } from "./ui.tsx"
import { keeperSentence, missingSentence, swapSentence, trackName } from "./words.ts"

const FIELDS = [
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
] as const

export const Inspector = ({
  track,
  busy,
  readOnly,
  libraryRead,
  dropping,
  onApprove,
  onResolve,
}: {
  track: InboxTrack
  busy: boolean
  readOnly: boolean
  libraryRead: boolean
  dropping: boolean
  onApprove: () => void
  onResolve: (choice: "swap" | "keep") => void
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

    <dl className="flex flex-col text-body-sm">
      {FIELDS.map(([label, key]) => {
        const needed = track.missing.some((missing) => missing.field === label)
        return (
          <div
            key={key}
            className="grid grid-cols-[84px_minmax(0,1fr)] gap-2 border-b border-border-subtle py-1.5 last:border-b-0"
          >
            <dt className="text-fg-tertiary">{label}</dt>
            <dd className={`break-words select-text ${needed ? "text-warning-fg" : ""}`}>
              {track.tags[key] ?? (needed ? "Missing" : "")}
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
          : track.swap
            ? "Has every Required field."
            : track.lane === "ready"
              ? "Has every Required field."
              : "Reading the file."}
      {track.state === "read" && !readOnly && " Drop or paste an image to change the cover."}
    </p>

    {track.keeper && (
      <p className="text-body-sm text-warning-fg">{track.swap ? swapSentence(track) : keeperSentence(track)}</p>
    )}

    <div className="mt-auto flex flex-col gap-2">
      {track.swap ? (
        <>
          <Button
            variant="primary"
            disabled={busy || readOnly || !libraryRead}
            onClick={() => onResolve("swap")}
            aria-label={`Swap the Keeper for ${trackName(track)}`}
          >
            Swap the Keeper
          </Button>
          <Button
            disabled={busy || readOnly || !libraryRead}
            onClick={() => onResolve("keep")}
            aria-label={`Keep the current file of ${trackName(track)}`}
          >
            Keep the current file
          </Button>
        </>
      ) : (
        <Button
          variant="primary"
          disabled={track.lane !== "ready" || busy || readOnly || !libraryRead}
          onClick={onApprove}
          aria-label={`Approve ${trackName(track)}`}
        >
          Approve <Kbd>↵</Kbd>
        </Button>
      )}
    </div>
  </aside>
)
