import { Dialog } from "@base-ui/react/dialog"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import type { SpotifyStatus } from "@muse/contract"

import { connectSpotifyAtom, disconnectSpotifyAtom, spotifyAtom } from "./client.ts"
import { Button, inputClass } from "./ui.tsx"
import { connectError, spotifyProblem } from "./words.ts"

/** Null until the domain has said. */
export const useSpotify = (): SpotifyStatus | null => {
  const status = useAtomValue(spotifyAtom)
  return AsyncResult.isSuccess(status) ? status.value : null
}

/** The connection at the foot of the sidebar, under Beatport's account. */
export const SpotifyAccount = ({ onConnect, onDisconnect }: { onConnect: () => void; onDisconnect: () => void }) => {
  const status = useSpotify()
  if (!status) return null
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-caption text-fg-secondary" title={status.clientId ?? undefined}>
          Spotify
        </span>
        {status.state === "connected" ? (
          <Button variant="ghost" size="sm" onClick={onDisconnect} aria-label="Disconnect Spotify">
            Disconnect
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={onConnect} aria-label="Connect Spotify">
            Connect
          </Button>
        )}
      </div>
      <p role="status" className="text-caption text-warning-fg">
        {spotifyProblem(status)}
      </p>
    </>
  )
}

export const useDisconnectSpotify = (onProblem: (text: string) => void) => {
  const disconnect = useAtomSet(disconnectSpotifyAtom, { mode: "promiseExit" })
  return async () => {
    const exit = await disconnect({ payload: undefined })
    if (Exit.isFailure(exit)) onProblem(connectError(Cause.squash(exit.cause)))
  }
}

export const ConnectSpotifyDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) => (
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Backdrop className="fixed inset-0 z-(--z-overlay) bg-(--overlay)" />
      <Dialog.Viewport className="fixed inset-0 z-(--z-modal) flex items-start justify-center px-4 pt-[18vh] pb-4">
        <Dialog.Popup className="flex w-full max-w-[380px] flex-col gap-4 rounded-2xl bg-modal p-6 shadow-lg">
          <Dialog.Title className="text-heading-lg">Connect Spotify</Dialog.Title>
          <Dialog.Description className="text-body-sm text-fg-secondary">
            Muse enriches Downtify tracks from Spotify through an app of your own. Create one at developer.spotify.com,
            then paste its client ID and secret here. Muse keeps them in the Keychain.
          </Dialog.Description>
          <ConnectForm onDone={() => onOpenChange(false)} />
        </Dialog.Popup>
      </Dialog.Viewport>
    </Dialog.Portal>
  </Dialog.Root>
)

const ConnectForm = ({ onDone }: { onDone: () => void }) => {
  const connect = useAtomSet(connectSpotifyAtom, { mode: "promiseExit" })
  const known = useSpotify()?.clientId ?? ""
  const [clientId, setClientId] = useState(known)
  const [secret, setSecret] = useState("")
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const isComplete = clientId.trim() !== "" && secret.trim() !== ""

  const submit = async () => {
    if (busy || !isComplete) return
    setBusy(true)
    setProblem(null)
    const exit = await connect({ payload: { clientId: clientId.trim(), secret: secret.trim() } })
    setBusy(false)
    if (Exit.isSuccess(exit)) return onDone()
    setProblem(connectError(Cause.squash(exit.cause)))
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      className="flex flex-col gap-3 text-body-sm"
    >
      <label className="flex flex-col gap-1">
        <span className="text-fg-secondary">Client ID</span>
        <input
          name="client-id"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={!known}
          value={clientId}
          onChange={(event) => setClientId(event.target.value)}
          className={`${inputClass} font-mono`}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-fg-secondary">Client secret</span>
        <input
          name="client-secret"
          type="password"
          autoComplete="off"
          autoFocus={Boolean(known)}
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          className={`${inputClass} font-mono`}
        />
      </label>
      <p role="alert" className="min-h-[22px] text-danger-fg">
        {problem}
      </p>
      <div className="flex justify-end gap-2">
        <Dialog.Close render={<Button disabled={busy} />}>Cancel</Dialog.Close>
        <Button type="submit" variant="primary" disabled={busy || !isComplete}>
          {busy ? "Connecting…" : "Connect"}
        </Button>
      </div>
    </form>
  )
}
