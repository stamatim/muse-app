import { Toast } from "@base-ui/react/toast"
import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useEffect, useEffectEvent, useState } from "react"
import {
  type InboxState,
  type InboxTrack,
  type Source,
  SOURCES,
  type SyncConflict,
  type VaultInfo,
} from "@muse/contract"

import { useAutomaticToasts } from "./automatic.ts"
import { BeatportAccount, SignInDialog, useSignOut } from "./beatport.tsx"
import { ConnectSpotifyDialog, SpotifyAccount, useDisconnectSpotify } from "./spotify.tsx"
import { onUndo } from "./channel-electrobun.ts"
import { chooseVaultAtom, coldStorageAtom, inboxAtom, openVaultAtom } from "./client.ts"
import { ColdStorage, useRestore } from "./cold-storage.tsx"
import { useCommands } from "./commands.ts"
import { useEnrichmentActions, useOpenedInbox } from "./enrichment.tsx"
import { Settings, useGenreActions } from "./genres.tsx"
import { History } from "./history.tsx"
import { isTyping } from "./keys.ts"
import { Library } from "./library.tsx"
import { Palette } from "./palette.tsx"
import { inboxSource, type Place, ROOM_KEYS } from "./places.ts"
import { Triage } from "./triage.tsx"
import { Toasts } from "./toasts.tsx"
import { Button, Kbd } from "./ui.tsx"
import { useTriage } from "./use-triage.ts"
import { useUndo } from "./undo.ts"
import { ReadOnlyBanner, useTakeOver } from "./writer.tsx"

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
      <Rooms vault={state.vault} tracks={state.tracks} conflicts={state.conflicts} libraryLeft={state.libraryLeft} />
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

const Rooms = ({
  vault,
  tracks,
  conflicts,
  libraryLeft,
}: {
  vault: VaultInfo
  tracks: readonly InboxTrack[]
  conflicts: readonly SyncConflict[]
  libraryLeft: number | null
}) => {
  const [place, setPlace] = useState<Place>("All")
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [askingMac, setAskingMac] = useState<string | null>(null)
  const undo = useUndo()
  useAutomaticToasts(undo)

  const source = inboxSource(place)
  // Another room leaves the Inbox as it was.
  const [lastSource, setLastSource] = useState<Source | null>(null)
  if (source !== undefined && source !== lastSource) setLastSource(source)
  const triage = useTriage({ source: source ?? lastSource, all: tracks, conflicts, libraryLeft, undo })

  const leaveTo = (then: () => void) => {
    void triage.leave().then((hasLeft) => {
      if (hasLeft) then()
    })
  }
  const go = (next: Place) => {
    setAskingMac(null)
    leaveTo(() => setPlace(next))
  }

  const [signingIn, setSigningIn] = useState(false)
  const toasts = Toast.useToastManager()
  const signOut = useSignOut((description) => toasts.add({ description, priority: "high" }))
  const [connectingSpotify, setConnectingSpotify] = useState(false)
  const disconnectSpotify = useDisconnectSpotify((description) => toasts.add({ description, priority: "high" }))
  const enrichment = useEnrichmentActions((description) => toasts.add({ description, priority: "high" }))
  const sayProblem = (description: string) => toasts.add({ description, priority: "high" })
  const genres = useGenreActions(sayProblem)
  useOpenedInbox(source !== undefined)
  const { choose } = useVaultActions()
  const { takeOver } = useTakeOver()
  const { restore } = useRestore(undo)
  const commands = useCommands({
    triage,
    isInboxOpen: source !== undefined,
    go,
    undo: (entry) => void undo(entry),
    restore,
    forgetMac: (id) => {
      go("Library")
      setAskingMac(id)
    },
    takeOver,
    signIn: () => setSigningIn(true),
    signOut: () => void signOut(),
    connectSpotify: () => setConnectingSpotify(true),
    disconnectSpotify: () => void disconnectSpotify(),
    chooseVault: () => leaveTo(choose),
    enrichNow: () => void enrichment.enrichNow(),
    setEnrichmentMode: (mode) => void enrichment.setMode(mode),
    mapGenre: (beatport, genre) => void genres.map(beatport, genre),
  })

  const onUndoKey = useEffectEvent(() => {
    // While typing, undo is about the text.
    if (isTyping(document.activeElement)) document.execCommand("undo")
    else void undo(null)
  })
  useEffect(() => onUndo(() => onUndoKey()), [])

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat) return
    const room = ROOM_KEYS[event.key]
    if (room) {
      setPaletteOpen(false)
      go(room)
    } else if (event.key.toLowerCase() === "k") {
      setPaletteOpen((isOpen) => !isOpen)
    } else {
      return
    }
    event.preventDefault()
  })
  useEffect(() => {
    const stop = new AbortController()
    window.addEventListener("keydown", (event) => onKeyDown(event), { signal: stop.signal })
    return () => stop.abort()
  }, [])

  return (
    <>
      <div className="flex h-full">
        <Sidebar
          vault={vault}
          tracks={tracks}
          place={place}
          onPlace={go}
          onPalette={() => setPaletteOpen(true)}
          onLeave={leaveTo}
          onSignIn={() => setSigningIn(true)}
          onSignOut={() => void signOut()}
          onConnectSpotify={() => setConnectingSpotify(true)}
          onDisconnectSpotify={() => void disconnectSpotify()}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <ReadOnlyBanner />
          <div className="flex min-h-0 flex-1">
            {place === "History" ? (
              <History onUndo={undo} />
            ) : place === "Settings" ? (
              <Settings onProblem={sayProblem} />
            ) : place === "Library" ? (
              <Library asking={askingMac} onAsk={setAskingMac} paused={paletteOpen || signingIn || connectingSpotify} />
            ) : place === "Cold storage" ? (
              <ColdStorage onUndo={undo} />
            ) : (
              <Triage
                triage={triage}
                paused={paletteOpen || signingIn || connectingSpotify}
                onEnrichNow={() => void enrichment.enrichNow()}
                onSettings={() => go("Settings")}
              />
            )}
          </div>
        </div>
      </div>
      <Palette open={paletteOpen} onOpenChange={setPaletteOpen} groups={commands} />
      <SignInDialog open={signingIn} onOpenChange={setSigningIn} />
      <ConnectSpotifyDialog open={connectingSpotify} onOpenChange={setConnectingSpotify} />
      <input
        ref={triage.coverInput}
        type="file"
        accept="image/*"
        hidden
        onChange={({ target }) => {
          const file = target.files?.[0]
          if (file && triage.selected) triage.setCover(triage.selected.path, file)
          // So choosing the same file again counts.
          target.value = ""
        }}
      />
      <Toasts />
    </>
  )
}

const Sidebar = ({
  vault,
  tracks,
  place,
  onPlace,
  onPalette,
  onLeave,
  onSignIn,
  onSignOut,
  onConnectSpotify,
  onDisconnectSpotify,
}: {
  vault: VaultInfo
  tracks: readonly InboxTrack[]
  place: Place
  onPlace: (place: Place) => void
  onPalette: () => void
  /** Saves what is unsaved, then does this. */
  onLeave: (then: () => void) => void
  onSignIn: () => void
  onSignOut: () => void
  onConnectSpotify: () => void
  onDisconnectSpotify: () => void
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
      <Button size="sm" onClick={onPalette}>
        <span className="flex-1 text-left">Search actions</span> <Kbd>⌘K</Kbd>
      </Button>
      <ToggleGroup
        aria-label="Room"
        orientation="vertical"
        value={[place]}
        onValueChange={([next]) => next && onPlace(next)}
        className="flex flex-col gap-0.5"
      >
        <PlaceToggle value="All" label="Inbox" keys="⌘1" count={tracks.length} />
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
        <PlaceToggle value="Library" label="Library" keys="⌘2" />
        <PlaceToggle
          value="Cold storage"
          label="Cold storage"
          keys="⌘3"
          count={AsyncResult.isSuccess(cold) ? cold.value.length : 0}
        />
        <PlaceToggle value="History" label="History" />
        <PlaceToggle value="Settings" label="Settings" />
      </ToggleGroup>
      <div className="mt-auto flex flex-col gap-1 border-t border-border-default px-2 pt-3">
        {problem && (
          <p role="alert" className="text-caption text-danger-fg">
            {problem}
          </p>
        )}
        <BeatportAccount onSignIn={onSignIn} onSignOut={onSignOut} />
        <SpotifyAccount onConnect={onConnectSpotify} onDisconnect={onDisconnectSpotify} />
        <div className="flex items-center justify-between gap-2">
          <span title={vault.path} className="truncate text-caption text-fg-secondary">
            {vault.name}
          </span>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onLeave(choose)}>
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
  keys,
  count,
  nested = false,
}: {
  value: Place
  label: string
  keys?: string
  count?: number
  nested?: boolean
}) => (
  <Toggle
    value={value}
    className={`flex items-center justify-between rounded-lg py-1.5 pr-2 text-left transition-colors duration-(--duration-fast) hover:bg-component-hover data-pressed:bg-component-hover data-pressed:font-medium data-pressed:text-fg-primary ${
      nested ? "pl-5 text-fg-secondary" : "pl-2 text-fg-primary"
    }`}
  >
    <span className="flex items-center gap-2">
      {label} {keys && <Kbd>{keys}</Kbd>}
    </span>
    {count !== undefined && <span className="font-mono text-caption text-fg-secondary tabular-nums">{count}</span>}
  </Toggle>
)
