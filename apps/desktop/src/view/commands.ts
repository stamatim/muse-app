import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ENRICHMENT_MODES, type EnrichmentMode, SOURCES, TAG_FIELDS } from "@muse/contract"

import { useBeatport } from "./beatport.tsx"
import { useSpotify } from "./spotify.tsx"
import { coldStorageAtom, historyAtom, rekordboxMacsAtom } from "./client.ts"
import { useEnrichment } from "./enrichment.tsx"
import { useGenres } from "./genres.tsx"
import type { CommandGroup } from "./palette.tsx"
import type { Place } from "./places.ts"
import type { TriageState } from "./use-triage.ts"
import { useWriter } from "./writer.tsx"
import {
  actionText,
  declineLabel,
  ENRICHMENT_MODE_NAMES,
  FIELD_NAMES,
  fileName,
  storedName,
  trackName,
} from "./words.ts"

const listOf = <A>(result: AsyncResult.AsyncResult<readonly A[], unknown>): readonly A[] =>
  AsyncResult.isSuccess(result) ? result.value : []

/** Everything Muse can do, whichever room is open. What can't be done now is there, but disabled. */
export const useCommands = ({
  triage,
  isInboxOpen,
  go,
  undo,
  restore,
  forgetMac,
  takeOver,
  signIn,
  signOut,
  connectSpotify,
  disconnectSpotify,
  chooseVault,
  enrichNow,
  setEnrichmentMode,
  mapGenre,
}: {
  triage: TriageState
  isInboxOpen: boolean
  go: (place: Place) => void
  undo: (entry: string | null) => void
  restore: (path: string) => void
  forgetMac: (id: string) => void
  takeOver: () => void
  signIn: () => void
  signOut: () => void
  connectSpotify: () => void
  disconnectSpotify: () => void
  chooseVault: () => void
  enrichNow: () => void
  setEnrichmentMode: (mode: EnrichmentMode) => void
  mapGenre: (beatport: string, genre: string) => void
}): (() => readonly CommandGroup[]) => {
  const genres = useGenres()
  const writer = useWriter()
  const beatport = useBeatport()
  const spotify = useSpotify()
  const enrichment = useEnrichment()
  const history = listOf(useAtomValue(historyAtom))
  const cold = listOf(useAtomValue(coldStorageAtom))
  const macs = listOf(useAtomValue(rekordboxMacsAtom))
  const { selected, can, counts } = triage
  const isWriter = triage.isWriter

  const inbox = (run: () => void) => () => {
    if (!isInboxOpen) go("All")
    run()
  }

  return () => [
    {
      value: selected ? trackName(selected) : "Track",
      items: [
        { id: "approve", label: "Approve", keys: "↵", disabled: !can.approve, run: () => void triage.approve() },
        { id: "edit", label: "Edit tags", keys: "E", disabled: !can.edit, run: inbox(triage.startEditing) },
        { id: "cover", label: "Choose a cover…", disabled: !can.setCover, run: triage.chooseCover },
        ...(selected?.match?.state === "pick" ? selected.match.candidates : []).map((candidate, i) => ({
          id: `match ${candidate.id}`,
          label: `Match to ${candidate.artist} - ${candidate.title}`,
          keys: String(i + 1),
          disabled: !can.pick,
          run: () => triage.pickMatch(i + 1),
        })),
        {
          id: "find",
          label: "Find a match on Beatport",
          keys: "F",
          disabled: !can.search,
          run: inbox(triage.startSearch),
        },
        {
          id: "keep-tags",
          label: (selected && declineLabel(selected)) ?? "Keep its own tags",
          keys: "0",
          disabled: !can.decline,
          run: triage.decline,
        },
        {
          id: "trash",
          label: "Move to Trash…",
          keys: "⌘⌫",
          disabled: !can.trash,
          run: inbox(() => triage.askTrash()),
        },
        { id: "swap", label: "Swap the Keeper", disabled: !can.resolve, run: () => triage.resolve("swap") },
        {
          id: "keep-original",
          label: "Keep the original",
          disabled: !can.settle,
          run: () => triage.resolveConflict("original"),
        },
        {
          id: "keep-conflict-copy",
          label: "Keep the conflict copy",
          disabled: !can.settle,
          run: () => triage.resolveConflict("copy"),
        },
        // A Library file's Sync conflict is no track that can be selected, so each has its own.
        ...triage.shown.conflicts.flatMap((conflict) => [
          {
            id: `keep-original-${conflict.path}`,
            label: `Keep the original of ${fileName(conflict.original)}`,
            disabled: !triage.canChange,
            run: () => triage.resolveConflictOf(conflict, "original"),
          },
          {
            id: `keep-conflict-copy-${conflict.path}`,
            label: `Keep the conflict copy of ${fileName(conflict.original)}`,
            disabled: !triage.canChange,
            run: () => triage.resolveConflictOf(conflict, "copy"),
          },
        ]),
        {
          id: "link-version",
          label: "Link as a new Version",
          disabled: !can.version,
          run: () => triage.resolveVersion("link"),
        },
        {
          id: "separate-version",
          label: "Keep apart, not a new Version",
          disabled: !can.version,
          run: () => triage.resolveVersion("separate"),
        },
        { id: "keep", label: "Keep the current file", disabled: !can.resolve, run: () => triage.resolve("keep") },
      ],
    },
    {
      value: "Inbox",
      items: [
        {
          id: "approve-all",
          label: counts.ready > 0 ? `Approve all Ready (${counts.ready})` : "Approve all Ready",
          keys: "⇧↵",
          disabled: !can.approveAll,
          run: () => void triage.approveAll(),
        },
        { id: "next", label: "Next track", keys: "J", run: inbox(() => triage.step(1)) },
        { id: "previous", label: "Previous track", keys: "K", run: inbox(() => triage.step(-1)) },
        { id: "show-all", label: "Show All", run: inbox(() => triage.setFilter("all")) },
        { id: "show-ready", label: "Show Ready", run: inbox(() => triage.setFilter("ready")) },
        { id: "show-attention", label: "Show Needs you", run: inbox(() => triage.setFilter("attention")) },
      ],
    },
    {
      value: "Go to",
      items: [
        { id: "inbox", label: "Inbox", keys: "⌘1", run: () => go("All") },
        ...SOURCES.map((source) => ({ id: source, label: `Inbox: ${source}`, run: () => go(source) })),
        { id: "library", label: "Library", keys: "⌘2", run: () => go("Library") },
        { id: "cold", label: "Cold storage", keys: "⌘3", run: () => go("Cold storage") },
        { id: "history", label: "History", run: () => go("History") },
        { id: "settings", label: "Settings", run: () => go("Settings") },
      ],
    },
    {
      value: "Vault",
      items: [
        { id: "undo", label: "Undo the last action", keys: "⌘Z", disabled: !isWriter, run: () => undo(null) },
        { id: "take-over", label: "Make changes on this Mac", disabled: !writer?.canTakeOver, run: takeOver },
        beatport?.state === "signed in"
          ? { id: "sign-out", label: "Sign out of Beatport", run: signOut }
          : { id: "sign-in", label: "Sign in to Beatport…", run: signIn },
        spotify?.state === "connected"
          ? { id: "disconnect-spotify", label: "Disconnect Spotify", run: disconnectSpotify }
          : { id: "connect-spotify", label: "Connect Spotify…", run: connectSpotify },
        { id: "vault", label: "Change vault…", run: chooseVault },
      ],
    },
    {
      value: "Enrichment",
      items: [
        { id: "enrich-now", label: "Enrich now", disabled: !isWriter, run: enrichNow },
        ...ENRICHMENT_MODES.map((mode) => ({
          id: `enrich ${mode}`,
          label: enrichment?.mode === mode ? `${ENRICHMENT_MODE_NAMES[mode]} (as now)` : ENRICHMENT_MODE_NAMES[mode],
          disabled: !isWriter || enrichment?.mode === mode,
          run: () => setEnrichmentMode(mode),
        })),
      ],
    },
    {
      value: "Map Beatport’s genre",
      isLong: true,
      items:
        selected?.unmappedGenre && genres
          ? genres.genres.map((genre) => ({
              id: `map genre ${genre}`,
              label: `Map ${selected.unmappedGenre} to ${genre}`,
              disabled: !isWriter,
              run: () => mapGenre(selected.unmappedGenre!, genre),
            }))
          : [],
    },
    {
      value: "Use another value",
      isLong: true,
      items: selected
        ? TAG_FIELDS.flatMap((field) =>
            selected.others[field].map(({ origin, value }) => ({
              id: `use ${field} ${origin}`,
              label: `${FIELD_NAMES[field]} from ${origin === "File" ? "the file" : origin}: ${value}`,
              disabled: !can.edit,
              run: () => triage.takeValue(field, origin),
            })),
          )
        : [],
    },
    {
      value: "Restore from Cold storage",
      isLong: true,
      items: cold.map((track) => ({
        id: `restore ${track.path}`,
        label: storedName(track),
        disabled: !isWriter,
        run: () => restore(track.path),
      })),
    },
    {
      value: "Undo",
      isLong: true,
      items: history
        .filter(({ undoable }) => undoable)
        .map((entry) => ({
          id: `undo ${entry.id}`,
          label: `${actionText(entry)}: ${fileName(entry.to)}`,
          disabled: !isWriter,
          run: () => undo(entry.id),
        })),
    },
    {
      value: "Forget a Mac",
      isLong: true,
      items: macs
        .filter(({ thisMac }) => !thisMac)
        .map(({ id, name }) => ({ id: `forget ${id}`, label: name, disabled: !isWriter, run: () => forgetMac(id) })),
    },
  ]
}
