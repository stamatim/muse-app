import { Toast } from "@base-ui/react/toast"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import type { RekordboxMac } from "@muse/contract"

import { forgetMacAtom, libraryAtom, rekordboxMacsAtom } from "./client.ts"
import { Badge, Button, SectionTitle } from "./ui.tsx"
import { useIsWriter, useNow } from "./writer.tsx"
import { duration, errorText, fileName, macText, rekordboxText, storedName } from "./words.ts"

/** Which Macs have each track in rekordbox. The searchable table is #72. */
export const Library = ({
  asking,
  onAsk,
}: {
  /** The Mac the user is being asked about. */
  asking: string | null
  onAsk: (id: string | null) => void
}) => {
  const library = useAtomValue(libraryAtom)
  const macs = useAtomValue(rekordboxMacsAtom)
  const tracks = AsyncResult.isSuccess(library) ? library.value : []
  const shared = AsyncResult.isSuccess(macs) ? macs.value : []
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="electrobun-webkit-app-region-drag px-8 pt-6 pb-4">
        <h1 className="text-heading-lg">Library</h1>
        <p className="text-fg-secondary">Processed tracks, and the Macs that have them in rekordbox.</p>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-8 pt-1 pb-24">
        {shared.length > 0 && <Macs macs={shared} asking={asking} onAsk={onAsk} />}
        {tracks.length === 0 ? (
          <div className="grid flex-1 place-items-center text-center">
            <div className="flex max-w-sm flex-col gap-1">
              <p className="text-heading-sm">The Library is empty</p>
              <p className="text-fg-secondary">Approved tracks go here.</p>
            </div>
          </div>
        ) : (
          <section aria-label="Tracks" className="flex flex-col gap-2">
            <SectionTitle>{`Tracks · ${tracks.length}`}</SectionTitle>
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
          </section>
        )}
      </div>
    </main>
  )
}

const Macs = ({
  macs,
  asking,
  onAsk,
}: {
  macs: readonly RekordboxMac[]
  asking: string | null
  onAsk: (id: string | null) => void
}) => {
  const now = useNow()
  const isWriter = useIsWriter()
  const toasts = Toast.useToastManager()
  const forget = useAtomSet(forgetMacAtom, { mode: "promiseExit" })
  const [busy, setBusy] = useState(false)

  const onForget = async ({ id, name }: RekordboxMac) => {
    setBusy(true)
    const exit = await forget({ payload: { id } })
    setBusy(false)
    onAsk(null)
    toasts.add(
      Exit.isFailure(exit)
        ? { description: errorText(Cause.squash(exit.cause)), priority: "high" }
        : { description: `${name} is forgotten` },
    )
  }

  return (
    <section aria-label="rekordbox on your Macs" className="flex flex-col gap-2">
      <SectionTitle>rekordbox on your Macs</SectionTitle>
      <ul className="overflow-hidden rounded-2xl bg-card shadow-sm">
        {macs.map((mac) => (
          <li
            key={mac.id}
            className="flex min-h-14 items-center justify-between gap-4 border-b border-border-subtle px-4 py-2 last:border-b-0"
          >
            <div className="min-w-0">
              <div className="truncate text-heading-sm">{mac.name}</div>
              <div
                className={`text-caption leading-[18px] ${mac.isReadable ? "text-fg-secondary" : "text-warning-fg"}`}
              >
                {asking === mac.id
                  ? "Muse will no longer ask before it replaces files that only this Mac has in rekordbox. If it runs Muse again, it comes back."
                  : macText(mac, now)}
              </div>
            </div>
            {mac.thisMac ? null : asking === mac.id ? (
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="ghost" autoFocus disabled={busy} onClick={() => onAsk(null)}>
                  Cancel
                </Button>
                <Button size="sm" disabled={busy || !isWriter} onClick={() => void onForget(mac)}>
                  {`Forget ${mac.name}`}
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                disabled={!isWriter}
                onClick={() => onAsk(mac.id)}
                aria-label={`Forget ${mac.name}`}
              >
                Forget
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
