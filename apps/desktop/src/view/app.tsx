import { Toast } from "@base-ui/react/toast"
import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useEffect, useEffectEvent, useState } from "react"
import { type InboxState, type InboxTrack, type Source, SOURCES, type VaultInfo } from "@muse/contract"

import { useAutomaticToasts } from "./automatic.ts"
import { onUndo } from "./channel-electrobun.ts"
import { chooseVaultAtom, coldStorageAtom, inboxAtom, openVaultAtom } from "./client.ts"
import { ColdStorage } from "./cold-storage.tsx"
import { History } from "./history.tsx"
import { Library } from "./library.tsx"
import { Triage } from "./triage.tsx"
import { Toasts } from "./toasts.tsx"
import { Button } from "./ui.tsx"
import { useUndo } from "./undo.ts"
import { ReadOnlyBanner } from "./writer.tsx"

export const App = () => {
  const inbox = useAtomValue(inboxAtom)
  if (AsyncResult.isFailure(inbox)) {
    return <Message title="Muse stopped responding">Quit and open it again. Your files are untouched.</Message>
  }
  if (!AsyncResult.isSuccess(inbox)) return <div className="electrobun-webkit-app-region-drag h-full" />
  const state = inbox.value
  if (!state.vault) return <Welcome unavailable={state.unavailable} />
  return (
    <Toast.Provider timeout={8000} limit={3}>
      <Rooms vault={state.vault} tracks={state.tracks} libraryLeft={state.libraryLeft} />
    </Toast.Provider>
  )
}

/** Why the last attempt to choose or open a vault failed, if it did. */
const useVaultActions = () => {
  const choose = useAtomSet(chooseVaultAtom)
  const open = useAtomSet(openVaultAtom)
  const chosen = useAtomValue(chooseVaultAtom)
  const opened = useAtomValue(openVaultAtom)
  const problem = Option.getOrNull(Option.orElse(AsyncResult.error(chosen), () => AsyncResult.error(opened)))
  return {
    choose: () => choose(),
    open: (path: string) => open({ payload: { path } }),
    busy: chosen.waiting || opened.waiting,
    problem:
      problem && ("reason" in problem && typeof problem.reason === "string" ? problem.reason : "That didn’t work."),
  }
}

const Message = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="electrobun-webkit-app-region-drag grid h-full place-items-center p-8">
    <div className="flex max-w-md flex-col items-center gap-3 text-center">
      <h1 className="font-serif text-display-md">{title}</h1>
      <div className="text-balance text-fg-secondary">{children}</div>
    </div>
  </main>
)

const Welcome = ({ unavailable }: { unavailable: InboxState["unavailable"] }) => {
  const { choose, open, busy, problem } = useVaultActions()
  return (
    <Message title={unavailable ? "Vault not found" : "Muse"}>
      <p>
        {unavailable
          ? `${unavailable.reason} If it’s on an external drive, connect it and try again.`
          : "Choose the folder that holds your music. Muse adds an Inbox, a Library and Cold storage if they’re missing, and leaves everything else alone."}
      </p>
      {unavailable && <p className="mt-2 font-mono text-caption break-all select-text">{unavailable.path}</p>}
      <div className="electrobun-webkit-app-region-no-drag mt-5 flex justify-center gap-2">
        {unavailable && (
          <Button variant="primary" disabled={busy} onClick={() => open(unavailable.path)}>
            Try again
          </Button>
        )}
        <Button variant={unavailable ? "secondary" : "primary"} disabled={busy} onClick={choose}>
          Choose vault
        </Button>
      </div>
      <p role="status" className="mt-3 min-h-[22px] text-danger-fg">
        {problem}
      </p>
    </Message>
  )
}

type Place = Source | "All" | "Library" | "Cold storage" | "History"

const Rooms = ({
  vault,
  tracks,
  libraryLeft,
}: {
  vault: VaultInfo
  tracks: readonly InboxTrack[]
  libraryLeft: number | null
}) => {
  const [place, setPlace] = useState<Place>("All")
  const undo = useUndo()
  useAutomaticToasts(undo)

  const onUndoKey = useEffectEvent(() => {
    const focused = document.activeElement
    // While typing, undo is about the text.
    if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) document.execCommand("undo")
    else void undo(null)
  })
  useEffect(() => onUndo(() => onUndoKey()), [])

  return (
    <>
      <div className="flex h-full">
        <Sidebar vault={vault} tracks={tracks} place={place} onPlace={setPlace} />
        <div className="flex min-w-0 flex-1 flex-col">
          <ReadOnlyBanner />
          <div className="flex min-h-0 flex-1">
            {place === "History" ? (
              <History onUndo={undo} />
            ) : place === "Library" ? (
              <Library />
            ) : place === "Cold storage" ? (
              <ColdStorage onUndo={undo} />
            ) : (
              <Triage
                key={place}
                source={place === "All" ? null : place}
                tracks={place === "All" ? tracks : tracks.filter((track) => track.source === place)}
                libraryLeft={libraryLeft}
                onUndo={undo}
              />
            )}
          </div>
        </div>
      </div>
      <Toasts />
    </>
  )
}

const Sidebar = ({
  vault,
  tracks,
  place,
  onPlace,
}: {
  vault: VaultInfo
  tracks: readonly InboxTrack[]
  place: Place
  onPlace: (place: Place) => void
}) => {
  const { choose, busy, problem } = useVaultActions()
  const cold = useAtomValue(coldStorageAtom)
  return (
    <nav
      aria-label="Rooms"
      className="flex w-(--sidebar) shrink-0 flex-col gap-5 border-r border-border-default bg-shell px-3 pb-4"
    >
      {/* Room for the traffic lights. */}
      <div className="electrobun-webkit-app-region-drag -mx-3 px-5 pt-11 font-serif text-[26px] leading-8">Muse</div>
      <ToggleGroup
        aria-label="Room"
        orientation="vertical"
        value={[place]}
        onValueChange={([next]) => next && onPlace(next)}
        className="flex flex-col gap-0.5"
      >
        <PlaceToggle value="All" label="Inbox" count={tracks.length} />
        {SOURCES.map((source) => (
          <PlaceToggle
            key={source}
            value={source}
            label={source}
            count={tracks.filter((track) => track.source === source).length}
            nested
          />
        ))}
        <div className="h-4" />
        <PlaceToggle value="Library" label="Library" />
        <PlaceToggle
          value="Cold storage"
          label="Cold storage"
          count={AsyncResult.isSuccess(cold) ? cold.value.length : 0}
        />
        <PlaceToggle value="History" label="History" />
      </ToggleGroup>
      <div className="mt-auto flex flex-col gap-1 border-t border-border-default px-2 pt-3">
        {problem && (
          <p role="alert" className="text-caption text-danger-fg">
            {problem}
          </p>
        )}
        <div className="flex items-center justify-between gap-2">
          <span title={vault.path} className="truncate text-caption text-fg-secondary">
            {vault.name}
          </span>
          <Button variant="ghost" size="sm" disabled={busy} onClick={choose}>
            Change vault
          </Button>
        </div>
      </div>
    </nav>
  )
}

const PlaceToggle = ({
  value,
  label,
  count,
  nested = false,
}: {
  value: Place
  label: string
  count?: number
  nested?: boolean
}) => (
  <Toggle
    value={value}
    className={`flex items-center justify-between rounded-lg py-1.5 pr-2 text-left transition-colors duration-(--duration-fast) hover:bg-component-hover data-pressed:bg-component-hover data-pressed:font-medium data-pressed:text-fg-primary ${
      nested ? "pl-5 text-fg-secondary" : "pl-2 text-fg-primary"
    }`}
  >
    <span>{label}</span>
    {count !== undefined && <span className="font-mono text-caption text-fg-secondary tabular-nums">{count}</span>}
  </Toggle>
)
