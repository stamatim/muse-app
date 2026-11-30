import { Effect, Exit, Layer, Scope, Semaphore, Stream, SubscriptionRef } from "effect"
import { type HistoryEntry, type InboxState, MuseRpcs, NotReady } from "@muse/contract"

import { MuseFs } from "./fs.ts"
import { IdentityEngine } from "./identity.ts"
import { openInbox } from "./inbox.ts"
import { openJournal } from "./journal.ts"
import { MachineState, Shell, VaultWatcher } from "./ports.ts"
import { openProcessing } from "./processing.ts"
import { prepareVault, vaultAt, vaultInfo } from "./vault.ts"

/** Remembers the last vault in a small JSON file outside any vault. */
export const machineStateLayer = (file: string) =>
  Layer.effect(
    MachineState,
    Effect.gen(function* () {
      const fs = yield* MuseFs
      return {
        lastVault: fs.readText(file).pipe(
          Effect.map((text) => {
            const saved = JSON.parse(text) as { lastVault?: unknown } | null
            return typeof saved?.lastVault === "string" ? saved.lastVault : null
          }),
          Effect.catchCause(() => Effect.succeed(null)),
        ),
        rememberVault: (path: string) =>
          fs
            .writeAtomic(file, `${JSON.stringify({ lastVault: path }, null, 2)}\n`)
            .pipe(Effect.catch((error) => Effect.logWarning("Could not remember the vault", error))),
      }
    }),
  )

const NO_VAULT: InboxState = { vault: null, unavailable: null, tracks: [] }

/** The RPC handlers: the one way in and out of the domain. */
export const MuseServerLayer = MuseRpcs.toLayer(
  Effect.gen(function* () {
    const machine = yield* MachineState
    const shell = yield* Shell
    const context = yield* Effect.context<MuseFs | IdentityEngine | VaultWatcher>()
    const appScope = yield* Effect.scope
    const state = yield* SubscriptionRef.make(NO_VAULT)
    const history = yield* SubscriptionRef.make<readonly HistoryEntry[]>([])
    const oneAtATime = yield* Semaphore.make(1)
    let open: {
      readonly root: string
      readonly scope: Scope.Closeable
      readonly processing: Effect.Success<ReturnType<typeof openProcessing>>
    } | null = null

    const processing = (path: string) =>
      Effect.suspend(() =>
        open ? Effect.succeed(open.processing) : Effect.fail(new NotReady({ path, reason: "No vault is open." })),
      )

    const openVault = (path: string) =>
      oneAtATime.withPermits(1)(
        Effect.gen(function* () {
          const vault = vaultAt(path)
          const info = vaultInfo(vault)
          yield* prepareVault(vault)
          if (open?.root === vault.root) return info

          const previous = open
          // First, so the Inbox never sees what an interrupted change left behind.
          const journal = yield* openJournal(vault)
          const scope = yield* Scope.fork(appScope)
          const inbox = yield* openInbox(vault).pipe(
            Scope.provide(scope),
            Effect.onExit((exit) => (Exit.isSuccess(exit) ? Effect.void : Scope.close(scope, exit))),
          )
          open = { root: vault.root, scope, processing: yield* openProcessing(vault, inbox, journal) }
          if (previous) yield* Scope.close(previous.scope, Exit.void)
          yield* SubscriptionRef.set(state, { vault: info, unavailable: null, tracks: [] })
          yield* inbox.changes.pipe(
            Stream.runForEach((tracks) => SubscriptionRef.set(state, { vault: info, unavailable: null, tracks })),
            Effect.forkIn(scope),
          )
          yield* journal.history.pipe(
            Stream.runForEach((entries) => SubscriptionRef.set(history, entries)),
            Effect.forkIn(scope),
          )
          yield* machine.rememberVault(vault.root)
          return info
        }).pipe(Effect.provideContext(context)),
      )

    const last = yield* machine.lastVault
    if (last) {
      yield* openVault(last).pipe(
        Effect.catch((error) =>
          SubscriptionRef.set(state, { ...NO_VAULT, unavailable: { path: error.path, reason: error.reason } }),
        ),
      )
    }

    return {
      Approve: ({ path }) => Effect.flatMap(processing(path), (open) => open.approve(path)),
      Unprocess: ({ path }) => Effect.flatMap(processing(path), (open) => open.unprocess(path)),
      SetCover: ({ path, image }) => Effect.flatMap(processing(path), (open) => open.setCover(path, image)),
      Undo: ({ entry }) => Effect.flatMap(processing(""), (open) => open.undo(entry)),
      WatchHistory: () => SubscriptionRef.changes(history).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
      GetCover: ({ path, size }) =>
        Effect.suspend(() => (open ? open.processing.getCover(path, size) : Effect.succeed(null))),
      ChooseVaultFolder: () => shell.chooseFolder,
      OpenVault: ({ path }) => openVault(path),
      // A slow reader only ever needs the newest state.
      WatchInbox: () => SubscriptionRef.changes(state).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" })),
    }
  }),
)
