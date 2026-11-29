import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useState } from "react"
import { type InboxState, type InboxTrack, type Source, SOURCES, type VaultInfo } from "@muse/contract"

import { chooseVaultAtom, inboxAtom, openVaultAtom } from "./client.ts"
import { Badge, Button } from "./ui.tsx"

export const App = () => {
  const inbox = useAtomValue(inboxAtom)
  if (AsyncResult.isFailure(inbox)) {
    return <Message title="Muse stopped responding">Quit and open it again. Your files are untouched.</Message>
  }
  if (!AsyncResult.isSuccess(inbox)) return <div className="electrobun-webkit-app-region-drag h-full" />
  const state = inbox.value
  return state.vault ? <Inbox vault={state.vault} tracks={state.tracks} /> : <Welcome unavailable={state.unavailable} />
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

const Inbox = ({ vault, tracks }: { vault: VaultInfo; tracks: readonly InboxTrack[] }) => {
  const [filter, setFilter] = useState<Source | "All">("All")
  const shown = filter === "All" ? tracks : tracks.filter((track) => track.source === filter)
  const reading = tracks.filter((track) => track.state === "reading").length
  return (
    <div className="flex h-full">
      <Sidebar vault={vault} tracks={tracks} filter={filter} onFilter={setFilter} />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="electrobun-webkit-app-region-drag px-8 pt-6 pb-4">
          <h1 className="text-heading-lg">{filter === "All" ? "Inbox" : filter}</h1>
          <p role="status" className="text-fg-secondary tabular-nums">
            {shown.length === 1 ? "1 track" : `${shown.length} tracks`}
            {reading > 0 && ` · reading ${reading}`}
          </p>
        </header>
        {shown.length === 0 ? (
          <Empty source={filter === "All" ? null : filter} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-8 pt-px pb-8">
            <ul className="overflow-hidden rounded-2xl bg-card shadow-sm">
              {shown.map((track) => (
                <Row key={track.path} track={track} />
              ))}
            </ul>
          </div>
        )}
      </main>
    </div>
  )
}

const Sidebar = ({
  vault,
  tracks,
  filter,
  onFilter,
}: {
  vault: VaultInfo
  tracks: readonly InboxTrack[]
  filter: Source | "All"
  onFilter: (filter: Source | "All") => void
}) => {
  const { choose, busy, problem } = useVaultActions()
  return (
    <nav
      aria-label="Rooms"
      className="flex w-(--sidebar) shrink-0 flex-col gap-5 border-r border-border-default bg-shell px-3 pb-4"
    >
      {/* Room for the traffic lights. */}
      <div className="electrobun-webkit-app-region-drag -mx-3 px-5 pt-11 font-serif text-[26px] leading-8">Muse</div>
      <ToggleGroup
        aria-label="Source"
        orientation="vertical"
        value={[filter]}
        onValueChange={([next]) => next && onFilter(next)}
        className="flex flex-col gap-0.5"
      >
        <SourceToggle value="All" label="Inbox" count={tracks.length} />
        {SOURCES.map((source) => (
          <SourceToggle
            key={source}
            value={source}
            label={source}
            count={tracks.filter((track) => track.source === source).length}
            nested
          />
        ))}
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

const SourceToggle = ({
  value,
  label,
  count,
  nested = false,
}: {
  value: Source | "All"
  label: string
  count: number
  nested?: boolean
}) => (
  <Toggle
    value={value}
    className={`flex items-center justify-between rounded-lg py-1.5 pr-2 text-left transition-colors duration-(--duration-fast) hover:bg-component-hover data-pressed:bg-component-hover data-pressed:font-medium data-pressed:text-fg-primary ${
      nested ? "pl-5 text-fg-secondary" : "pl-2 text-fg-primary"
    }`}
  >
    <span>{label}</span>
    <span className="font-mono text-caption text-fg-secondary tabular-nums">{count}</span>
  </Toggle>
)

const Empty = ({ source }: { source: Source | null }) => (
  <div className="grid flex-1 place-items-center px-8 pb-24 text-center">
    <div className="flex max-w-sm flex-col gap-1">
      <p className="text-heading-sm">{source ? `Nothing from ${source}` : "The Inbox is empty"}</p>
      <p className="text-fg-secondary">
        Files you add to <span className="font-mono text-body-sm">Inbox/{source ?? "Downtify"}</span> appear here on
        their own.
      </p>
    </div>
  </div>
)

const duration = (secs: number): string => {
  const whole = Math.round(secs)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`
}

const Row = ({ track }: { track: InboxTrack }) => {
  const name = track.title ? [track.artist, track.title].filter(Boolean).join(" - ") : track.fileName
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto_48px_56px] items-center gap-4 border-b border-border-subtle px-4 py-2 [contain-intrinsic-size:auto_57px] [content-visibility:auto] last:border-b-0">
      <div className="min-w-0">
        <div className="truncate text-heading-sm select-text">{name}</div>
        <div className="truncate font-mono text-caption leading-[18px] text-fg-tertiary select-text">
          {track.path.replace(/^Inbox\//, "")}
        </div>
      </div>
      <div className="flex gap-2">
        {track.state === "unplayable" && <Badge tone="danger">Unplayable</Badge>}
        <Badge>{track.source}</Badge>
      </div>
      <span className="font-mono text-caption text-fg-secondary uppercase">{track.format}</span>
      <span className="text-right font-mono text-caption text-fg-secondary tabular-nums">
        {track.state === "reading" ? "Reading" : track.durationSecs === null ? "" : duration(track.durationSecs)}
      </span>
    </li>
  )
}
