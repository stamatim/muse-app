import { Effect, Exit, Layer, Redacted, Scope, Semaphore, Stream, SubscriptionRef } from "effect"
import { hostname } from "node:os"
import { randomUUID } from "node:crypto"
import {
  CatalogFailed,
  type ColdTrack,
  type EnrichmentStatus,
  type Genres,
  type HistoryEntry,
  type InboxState,
  type LibraryTrack,
  MuseRpcs,
  NotReady,
  NotWriter,
  type RekordboxMac,
  type WriterStatus,
} from "@muse/contract"

import { MuseFs } from "./fs.ts"
import { IdentityEngine } from "./identity.ts"
import { recordedTrack } from "./catalog-record.ts"
import { besideConflict, openConflicts } from "./conflicts.ts"
import { besideKeeper, openDuplicates } from "./duplicates.ts"
import { isEnriching, openEnrichment } from "./enrichment.ts"
import { NO_GENRES, openGenres, ownGenreEdits } from "./genres.ts"
import { openInbox } from "./inbox.ts"
import { openJournal } from "./journal.ts"
import { find } from "./matching.ts"
import { Beatport, MachineState, RekordboxReader, Shell, Spotify, VaultWatcher } from "./ports.ts"
import { openProcessing } from "./processing.ts"
import { readAudio } from "./preview.ts"
import { openRekordbox, type Rekordbox } from "./rekordbox.ts"
import type { Role } from "./role.ts"
import { openStored } from "./stored.ts"
import { openTracks } from "./tracks.ts"
import { checkVault, prepareVault, type Vault, vaultAt, vaultInfo } from "./vault.ts"
import { openVaultSettings } from "./vault-settings.ts"
import { openWorks } from "./works.ts"
import { ignoreCache, openWriter, type Writer } from "./writer.ts"

type Run = { readonly name: string; readonly session: string; readonly isRunning: (session: string) => boolean }

const thisRun = (): Run => ({
  // Only the first part: the rest depends on the network.
  name: hostname().split(".")[0] || "Another machine",
  session: String(process.pid),
  isRunning: (session) => {
    try {
      return Number(session) > 0 && process.kill(Number(session), 0)
    } catch (error) {
      return (error as { code?: string }).code === "EPERM"
    }
  },
})

/** Remembers the last vault, and an id for this machine, in a small JSON file outside any vault. */
export const machineStateLayer = (file: string, { name, session, isRunning }: Run = thisRun()) =>
  Layer.effect(
    MachineState,
    Effect.gen(function* () {
      const fs = yield* MuseFs
      const read = fs.readText(file).pipe(
        Effect.map((text) => {
          const saved = JSON.parse(text) as { lastVault?: unknown; machine?: unknown } | null
          return {
            lastVault: typeof saved?.lastVault === "string" ? saved.lastVault : null,
            machine: typeof saved?.machine === "string" ? saved.machine : null,
          }
        }),
        Effect.catchCause(() => Effect.succeed({ lastVault: null, machine: null })),
      )
      const save = (lastVault: string | null) =>
        fs
          .writeAtomic(file, `${JSON.stringify({ lastVault, machine: id }, null, 2)}\n`)
          .pipe(Effect.catch((error) => Effect.logWarning("Could not remember this machine", error)))
      const saved = yield* read
      const id = saved.machine ?? randomUUID()
      if (!saved.machine) yield* save(saved.lastVault)
      return {
        lastVault: Effect.map(read, ({ lastVault }) => lastVault),
        rememberVault: save,
        me: { id, name, session },
        isRunning,
      }
    }),
  )

const NO_VAULT: InboxState = { vault: null, unavailable: null, tracks: [], conflicts: [], libraryLeft: null }

/** The RPC handlers: the one way in and out of the domain. */
export const MuseServerLayer = MuseRpcs.toLayer(
  Effect.gen(function* () {
    const machine = yield* MachineState
    const shell = yield* Shell
    const beatport = yield* Beatport
    const spotify = yield* Spotify
    const context = yield* Effect.context<MuseFs | IdentityEngine | VaultWatcher | MachineState | RekordboxReader>()
    const appScope = yield* Effect.scope
    const state = yield* SubscriptionRef.make(NO_VAULT)
    const history = yield* SubscriptionRef.make<readonly HistoryEntry[]>([])
    const cold = yield* SubscriptionRef.make<readonly ColdTrack[]>([])
    const library = yield* SubscriptionRef.make<readonly LibraryTrack[]>([])
    /** Goes up whenever what the inspector shows of a Library track may have changed. */
    const libraryTick = yield* SubscriptionRef.make(0)
    const macs = yield* SubscriptionRef.make<readonly RekordboxMac[]>([])
    const writerStatus = yield* SubscriptionRef.make<WriterStatus | null>(null)
    const enrichmentStatus = yield* SubscriptionRef.make<EnrichmentStatus>({ mode: "automatic", waiting: [] })
    const genreBook = yield* SubscriptionRef.make<Genres>(NO_GENRES)
    const oneAtATime = yield* Semaphore.make(1)

    let open: {
      readonly vault: Vault
      readonly scope: Scope.Closeable
      readonly writer: Writer
      readonly rekordbox: Rekordbox
      rooms: Rooms
    } | null = null

    /** What one role sees of a vault. Opened afresh when the role changes. */
    const openRooms = Effect.fnUntraced(function* (
      vault: Vault,
      vaultScope: Scope.Scope,
      writer: Writer,
      rekordbox: Rekordbox,
      role: Role,
    ) {
      const scope = yield* Scope.fork(vaultScope)
      return yield* Effect.gen(function* () {
        if (role === "writer") yield* prepareVault(vault)
        // First, so the Inbox never sees what an interrupted change left behind.
        const journal = yield* openJournal(vault, role)
        const settings = yield* openVaultSettings(vault)
        const tracks = yield* openTracks(vault)
        const enriching = Effect.map(
          Effect.all([SubscriptionRef.get(beatport.status), SubscriptionRef.get(spotify.status)]),
          ([fromBeatport, fromSpotify]) => isEnriching(role, fromBeatport, fromSpotify),
        )
        const genres = yield* openGenres(vault)
        const conflicts = yield* openConflicts(vault, tracks)
        const inbox = yield* openInbox(vault, role, tracks, enriching, SubscriptionRef.get(genres.book), conflicts.look)
        const stored = yield* openStored(vault, tracks, conflicts.look)
        const works = yield* openWorks(vault, tracks)
        const processing = yield* openProcessing(
          vault,
          tracks,
          stored,
          inbox,
          works,
          journal,
          rekordbox,
          beatport,
          conflicts,
          writer.ensure,
        )
        const duplicates = yield* openDuplicates(vault, role, tracks, stored, inbox, works, processing, rekordbox)
        const enrichment = yield* openEnrichment(
          role,
          tracks,
          inbox,
          processing,
          beatport,
          spotify,
          settings.enrichmentMode,
        )
        yield* Stream.zipLatest(SubscriptionRef.changes(beatport.status), SubscriptionRef.changes(spotify.status)).pipe(
          Stream.map(([fromBeatport, fromSpotify]) => isEnriching(role, fromBeatport, fromSpotify)),
          Stream.changesWith((a, b) => a.beatport === b.beatport && a.spotify === b.spotify),
          Stream.drop(1),
          Stream.runForEach(() => inbox.refresh),
          Effect.forkIn(scope),
        )
        // Every track's genre may be different now.
        yield* SubscriptionRef.changes(genres.book).pipe(
          Stream.drop(1),
          Stream.runForEach(() => inbox.refresh),
          Effect.forkIn(scope),
        )
        return { role, scope, inbox, journal, processing, duplicates, conflicts, settings, enrichment, genres, tracks }
      }).pipe(
        Scope.provide(scope),
        Effect.onExit((exit) => (Exit.isSuccess(exit) ? Effect.void : Scope.close(scope, exit))),
      )
    })
    type Rooms = Effect.Success<ReturnType<typeof openRooms>>

    const show = Effect.fnUntraced(function* (
      vault: Vault,
      { inbox, journal, duplicates, conflicts, enrichment, genres, tracks, scope }: Rooms,
    ) {
      // A file read or written, or a different genre list. Both include an edit, which ends by reading the file.
      yield* Stream.merge(SubscriptionRef.changes(tracks.version), SubscriptionRef.changes(genres.book)).pipe(
        Stream.runForEach(() => SubscriptionRef.update(libraryTick, (n) => n + 1)),
        Effect.forkIn(scope),
      )
      yield* SubscriptionRef.changes(genres.book).pipe(
        Stream.runForEach((book) => SubscriptionRef.set(genreBook, book)),
        Effect.forkIn(scope),
      )
      yield* SubscriptionRef.changes(enrichment.status).pipe(
        Stream.runForEach((status) => SubscriptionRef.set(enrichmentStatus, status)),
        Effect.forkIn(scope),
      )
      yield* Stream.zipLatestAll(
        inbox.changes,
        duplicates.keepers,
        duplicates.versions,
        duplicates.libraryLeft,
        conflicts.changes,
      ).pipe(
        Stream.runForEach(([tracks, keepers, versions, libraryLeft, found]) =>
          SubscriptionRef.set(state, {
            vault: vaultInfo(vault),
            unavailable: null,
            tracks: tracks.map((track) =>
              besideConflict(
                besideKeeper(track, keepers.get(track.path) ?? null, versions.get(track.path) ?? null),
                found,
              ),
            ),
            conflicts: found,
            libraryLeft,
          }),
        ),
        Effect.forkIn(scope),
      )
      yield* duplicates.library.pipe(
        Stream.runForEach((tracks) => SubscriptionRef.set(library, tracks)),
        Effect.forkIn(scope),
      )
      yield* duplicates.coldStorage.pipe(
        Stream.runForEach((tracks) => SubscriptionRef.set(cold, tracks)),
        Effect.forkIn(scope),
      )
      yield* journal.history.pipe(
        Stream.runForEach((entries) => SubscriptionRef.set(history, entries)),
        Effect.forkIn(scope),
      )
    })

    /** Opens the rooms again if this machine has become, or is no longer, the Writer. */
    const followRole = oneAtATime.withPermits(1)(
      Effect.gen(function* () {
        const now = open
        if (!now) return
        const role = yield* now.writer.role
        if (role === now.rooms.role) return
        const before = now.rooms
        const next = yield* openRooms(now.vault, now.scope, now.writer, now.rekordbox, role)
        now.rooms = next
        yield* Scope.close(before.scope, Exit.void)
        yield* show(now.vault, next)
      }).pipe(Effect.provideContext(context)),
    )

    const noVault = (path: string) => new NotReady({ path, reason: "No vault is open." })

    /** Every command that changes the vault goes through here. */
    const writerRooms = (path: string) =>
      Effect.gen(function* () {
        if (!open) return yield* noVault(path)
        if (open.rooms.role !== "writer") return yield* new NotWriter()
        return open.rooms
      })

    const asWriter = (path: string) => Effect.map(writerRooms(path), ({ processing }) => processing)

    /** Picking a match is the user asking for its cover, too. */
    const resolveMatch = (path: string, id: string | null) =>
      Effect.flatMap(writerRooms(path), ({ processing, enrichment }) =>
        Effect.tap(processing.resolveMatch(path, id), () => enrichment.ask([path])),
      )

    const openVault = (path: string) =>
      oneAtATime.withPermits(1)(
        Effect.gen(function* () {
          const vault = vaultAt(path)
          const info = vaultInfo(vault)
          yield* checkVault(vault)
          if (open?.vault.root === vault.root) {
            if (open.rooms.role === "writer") yield* prepareVault(vault)
            return info
          }

          const previous = open
          const scope = yield* Scope.fork(appScope)
          const [writer, rekordbox, rooms] = yield* Effect.gen(function* () {
            yield* ignoreCache(vault)
            const writer = yield* openWriter(vault)
            // For the whole time the vault is open: a reader reports what its rekordbox has, too.
            const rekordbox = yield* openRekordbox(vault)
            const rooms = yield* openRooms(vault, scope, writer, rekordbox, yield* writer.role)
            return [writer, rekordbox, rooms] as const
          }).pipe(
            Scope.provide(scope),
            Effect.onExit((exit) => (Exit.isSuccess(exit) ? Effect.void : Scope.close(scope, exit))),
          )
          open = { vault, scope, writer, rekordbox, rooms }
          if (previous) yield* Scope.close(previous.scope, Exit.void)
          yield* SubscriptionRef.set(state, { ...NO_VAULT, vault: info })
          yield* show(vault, rooms)
          yield* writer.changes.pipe(
            Stream.runForEach((status) => SubscriptionRef.set(writerStatus, status)),
            Effect.forkIn(scope),
          )
          yield* writer.changes.pipe(
            Stream.runForEach(() =>
              followRole.pipe(Effect.catch((error) => Effect.logWarning("Following the Writer lock", error))),
            ),
            Effect.forkIn(scope),
          )
          yield* rekordbox.macs.pipe(
            Stream.runForEach((found) => SubscriptionRef.set(macs, found)),
            Effect.forkIn(scope),
          )
          yield* machine.rememberVault(vault.root)
          return info
        }).pipe(Effect.provideContext(context)),
      )

    const findMatches = Effect.fnUntraced(function* (path: string, text: string) {
      const processing = yield* asWriter(path)
      yield* processing.mayMatch(path)
      if (!text.trim()) return 0
      const found = yield* find(beatport, text.trim()).pipe(
        Effect.catchTag("CatalogUnreachable", () => new CatalogFailed({ reason: "unreachable" })),
        Effect.catchTag("CatalogSignedOut", () => new CatalogFailed({ reason: "signed out" })),
      )
      if (found.length > 0) yield* processing.offerMatches(path, found.map(recordedTrack))
      return found.length
    })

    const takeOver = Effect.gen(function* () {
      if (!open) return yield* noVault("")
      yield* open.writer.takeOver
      yield* followRole
    })

    const forgetMac = Effect.fnUntraced(function* (id: string) {
      if (!open) return yield* noVault("")
      yield* open.writer.ensure
      yield* open.rekordbox.forget(id)
    })

    const last = yield* machine.lastVault
    if (last) {
      yield* openVault(last).pipe(
        Effect.catch((error) =>
          SubscriptionRef.set(state, { ...NO_VAULT, unavailable: { path: error.path, reason: error.reason } }),
        ),
      )
    }

    return {
      Approve: ({ path }) => Effect.flatMap(asWriter(path), (open) => open.approve(path)),
      ApproveAll: ({ paths }) => Effect.flatMap(asWriter(""), (open) => open.approveAll(paths)),
      EditTags: ({ path, edits }) =>
        Effect.gen(function* () {
          const { processing, genres } = yield* writerRooms(path)
          const own = yield* ownGenreEdits(path, edits, yield* SubscriptionRef.get(genres.book))
          return yield* processing.editTags(path, own)
        }),
      UseValue: ({ path, field, origin }) =>
        Effect.flatMap(asWriter(path), (open) => open.useValue(path, field, origin)),
      ResolveMatch: ({ path, id }) => resolveMatch(path, id),
      FindMatches: ({ path, text }) => findMatches(path, text),
      WatchBeatport: () =>
        SubscriptionRef.changes(beatport.status).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
      WatchBeatportRequests: () => Stream.fromPubSub(beatport.requests),
      SignIn: ({ username, password }) => beatport.signIn(username.trim(), Redacted.make(password)),
      SignOut: () => beatport.signOut,
      WatchSpotify: () =>
        SubscriptionRef.changes(spotify.status).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
      ConnectSpotify: ({ clientId, secret }) => spotify.connect(clientId, Redacted.make(secret)),
      DisconnectSpotify: () => spotify.disconnect,
      WatchEnrichment: () =>
        SubscriptionRef.changes(enrichmentStatus).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
      SetEnrichmentMode: ({ mode }) =>
        Effect.flatMap(writerRooms(""), ({ settings }) => settings.setEnrichmentMode(mode)),
      WatchGenres: () => SubscriptionRef.changes(genreBook).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
      SetGenres: ({ genres }) => Effect.flatMap(writerRooms(""), (rooms) => rooms.genres.setGenres(genres)),
      MapGenre: ({ beatport, genre, add }) =>
        Effect.flatMap(writerRooms(""), (rooms) => rooms.genres.mapGenre(beatport, genre, add)),
      EnrichNow: () => Effect.flatMap(writerRooms(""), ({ enrichment }) => enrichment.ask("all")),
      OpenedInbox: () => Effect.suspend(() => open?.rooms.enrichment.opened ?? Effect.void),
      ResolveCard: ({ path, choice, keeper }) =>
        Effect.flatMap(asWriter(path), (open) => open.resolveCard(path, choice, keeper)),
      ResolveVersion: ({ path, choice, version }) =>
        Effect.flatMap(asWriter(path), (open) => open.resolveVersion(path, choice, version)),
      ResolveConflict: ({ path, keep, conflict }) =>
        Effect.flatMap(asWriter(path), (open) => open.resolveConflict(path, keep, conflict)),
      WatchRekordboxMacs: () => SubscriptionRef.changes(macs).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
      ForgetMac: ({ id }) => forgetMac(id),
      Unprocess: ({ path }) => Effect.flatMap(asWriter(path), (open) => open.unprocess(path)),
      Restore: ({ path }) => Effect.flatMap(asWriter(path), (open) => open.restore(path)),
      TrashUnplayable: ({ path }) => Effect.flatMap(asWriter(path), (open) => open.trashUnplayable(path)),
      // A reader may listen too: it changes nothing.
      ReadAudio: ({ path }) =>
        Stream.unwrap(
          Effect.suspend(() => (open ? Effect.succeed(readAudio(open.vault, path)) : Effect.fail(noVault(path)))),
        ).pipe(Stream.provideContext(context)),
      WatchColdStorage: () => SubscriptionRef.changes(cold).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
      WatchLibraryTrack: ({ path }) =>
        SubscriptionRef.changes(libraryTick).pipe(
          Stream.buffer({ capacity: 1, strategy: "sliding" }),
          Stream.mapEffect(() =>
            Effect.suspend(() => (open ? open.rooms.processing.libraryTrack(path) : Effect.succeed(null))),
          ),
          Stream.changesWith((a, b) => Bun.deepEquals(a, b)),
          Stream.buffer({ capacity: 1, strategy: "sliding" }),
        ),
      WatchLibrary: () => SubscriptionRef.changes(library).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
      SetCover: ({ path, image }) => Effect.flatMap(asWriter(path), (open) => open.setCover(path, image)),
      Undo: ({ entry }) => Effect.flatMap(asWriter(""), (open) => open.undo(entry)),
      WatchHistory: () => SubscriptionRef.changes(history).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
      WatchWriter: () =>
        SubscriptionRef.changes(writerStatus).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
      TakeOver: () => takeOver,
      GetCover: ({ path, size }) =>
        Effect.suspend(() => (open ? open.rooms.processing.getCover(path, size) : Effect.succeed(null))),
      ChooseVaultFolder: () => shell.chooseFolder,
      OpenVault: ({ path }) => openVault(path),
      // A slow reader only ever needs the newest state.
      WatchInbox: () => SubscriptionRef.changes(state).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
    }
  }),
)
