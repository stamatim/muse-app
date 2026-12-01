import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"

import { libraryAtom } from "./client.ts"
import { Badge } from "./ui.tsx"
import { duration, fileName, rekordboxText, storedName, unreadableText } from "./words.ts"

/** Which Macs have each track in rekordbox. The searchable table is #72. */
export const Library = () => {
  const library = useAtomValue(libraryAtom)
  const tracks = AsyncResult.isSuccess(library) ? library.value : []
  const unreadable = tracks[0]?.rekordbox.unreadable ?? []
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="electrobun-webkit-app-region-drag px-8 pt-6 pb-4">
        <h1 className="text-heading-lg">Library</h1>
        <p className="text-fg-secondary">
          {unreadable.length > 0
            ? `${unreadableText(unreadable)}.`
            : "Processed tracks, and the Macs that have them in rekordbox."}
        </p>
      </header>
      {tracks.length === 0 ? (
        <div className="grid flex-1 place-items-center px-8 pb-24 text-center">
          <div className="flex max-w-sm flex-col gap-1">
            <p className="text-heading-sm">The Library is empty</p>
            <p className="text-fg-secondary">Approved tracks go here.</p>
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-8 pt-1 pb-24">
          <ul className="overflow-hidden rounded-2xl bg-card shadow-sm">
            {tracks.map((track) => (
              <li
                key={track.path}
                className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto_48px_44px] items-center gap-3 border-b border-border-subtle px-4 py-2 [contain-intrinsic-size:auto_57px] [content-visibility:auto] last:border-b-0"
              >
                <div className="min-w-0 select-text">
                  <div className="truncate text-heading-sm">
                    {storedName({ ...track, fileName: fileName(track.path) })}
                  </div>
                  <div className="truncate font-mono text-caption leading-[18px] text-fg-tertiary">{track.path}</div>
                </div>
                <span className="text-caption">
                  {track.rekordbox.state !== "clear" && (
                    <Badge tone={track.rekordbox.state === "unknown" ? "warning" : "neutral"}>
                      {`rekordbox: ${rekordboxText(track.rekordbox)}`}
                    </Badge>
                  )}
                </span>
                <span className="font-mono text-caption text-fg-secondary uppercase">{track.format}</span>
                <span className="text-right font-mono text-caption text-fg-secondary tabular-nums">
                  {track.durationSecs === null ? "" : duration(track.durationSecs)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </main>
  )
}
