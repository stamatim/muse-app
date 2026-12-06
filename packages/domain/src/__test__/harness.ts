/**
 * The RPC seam (#54, Testing Decisions). Tests send RPC commands and check the files in a
 * temp vault and the state the domain sends back. The filesystem, `.muse/` and cache are real;
 * the native module, Catalog, rekordbox reader, shell, clock and watcher events are fakes.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { Context, Effect, Exit, Layer, PubSub, Queue, Redacted, Scope, Stream, SubscriptionRef } from "effect"
import { RpcTest } from "effect/rpc"
import { TestClock } from "effect/testing"
import {
  type BeatportRequest,
  type BeatportStatus,
  type InboxState,
  MuseRpcs,
  SignInFailed,
  type SpotifyStatus,
} from "@muse/contract"

import { MuseServerLayer, machineStateLayer } from "../server.ts"
import {
  Beatport,
  CatalogSignedOut,
  type CatalogTrack,
  CatalogUnreachable,
  RekordboxReader,
  type RekordboxReading,
  RekordboxUnreadable,
  Shell,
  Spotify,
  VaultWatcher,
  WatchFailed,
} from "../ports.ts"
import type { FileMoveFailed } from "../errors.ts"
import { MuseFs } from "../fs.ts"
import { IdentityEngine } from "../identity.ts"
import { NativeIdentityLive } from "../identity-native.ts"
import { FakeIdentity, TestLayer, TestTrash } from "./test-fakes.ts"
import { writeSineWav } from "./test-wav.ts"

/** Real time, whatever the test clock says: lets file I/O and fibers make progress. */
const breathe = (ms = 10) => Effect.promise(() => new Promise<void>((done) => setTimeout(done, ms)))

export type HarnessOptions = {
  /** Uses the real native module instead of the fake. */
  readonly native?: boolean
}

const makeHarness = Effect.fnUntraced(function* (options: HarnessOptions) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "muse-rpc-")))
  yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(root, { recursive: true, force: true })))
  const vault = join(root, "vault")
  mkdirSync(vault)

  // Fakes a test can script.
  let chosenFolder: string | null = vault
  let watchers = 0
  const events = new Set<Queue.Queue<string, WatchFailed>>()
  let catalog: readonly CatalogTrack[] = []
  let searchResults: readonly CatalogTrack[] | null = null
  let isBeatportDown = false
  let areCoversDown = false
  const asked: string[] = []
  const covers = new Map<string, Uint8Array>()
  const beatportStatus = yield* SubscriptionRef.make<BeatportStatus>({
    state: "signed out",
    username: null,
    unreachable: false,
    fallback: false,
  })
  const setBeatport = (change: Partial<BeatportStatus>) =>
    SubscriptionRef.update(beatportStatus, (now) => ({ ...now, ...change }))
  let onAsk: Effect.Effect<void> = Effect.void
  const ask = <A>(question: string, answer: () => A) =>
    Effect.gen(function* () {
      if ((yield* SubscriptionRef.get(beatportStatus)).state !== "signed in") return yield* new CatalogSignedOut()
      asked.push(question)
      yield* onAsk
      if (isBeatportDown) return yield* new CatalogUnreachable({ cause: "test" })
      return answer()
    })
  let rekordbox: readonly string[] | "absent" | "unreadable" | "stuck" = "absent"

  let spotifyCatalog: readonly CatalogTrack[] = []
  let isSpotifyDown = false
  const spotifyAsked: string[] = []
  const spotifyStatus = yield* SubscriptionRef.make<SpotifyStatus>({
    state: "not connected",
    clientId: null,
    unreachable: false,
  })
  const setSpotify = (change: Partial<SpotifyStatus>) =>
    SubscriptionRef.update(spotifyStatus, (now) => ({ ...now, ...change }))
  const askSpotify = <A>(question: string, answer: () => A) =>
    Effect.gen(function* () {
      if ((yield* SubscriptionRef.get(spotifyStatus)).state !== "connected") return yield* new CatalogSignedOut()
      spotifyAsked.push(question)
      if (isSpotifyDown) return yield* new CatalogUnreachable({ cause: "test" })
      return answer()
    })

  const fakes = Layer.mergeAll(
    Layer.succeed(Shell, { chooseFolder: Effect.sync(() => chosenFolder) }),
    Layer.succeed(VaultWatcher, {
      watch: () =>
        Effect.acquireRelease(
          Effect.gen(function* () {
            const queue = yield* Queue.unbounded<string, WatchFailed>()
            events.add(queue)
            watchers += 1
            return queue
          }),
          (queue) => Effect.sync(() => void events.delete(queue)),
        ).pipe(Effect.map(Stream.fromQueue)),
    }),
    Layer.succeed(Beatport, {
      status: beatportStatus,
      requests: yield* PubSub.unbounded<BeatportRequest>(),
      signIn: (username, password) =>
        Redacted.value(password) === "right"
          ? setBeatport({ state: "signed in", username })
          : new SignInFailed({ reason: "wrong login" }),
      signOut: setBeatport({ state: "signed out", username: null }),
      track: (id) => ask(`id ${id}`, () => catalog.find((track) => track.id === id) ?? null),
      byIsrc: (isrc) => ask(`isrc ${isrc}`, () => catalog.filter(({ tags }) => tags.isrc === isrc)),
      search: (text) => ask(`search ${text}`, () => searchResults ?? catalog),
      cover: (url) =>
        Effect.suspend(() => {
          asked.push(`cover ${url}`)
          return isBeatportDown || areCoversDown
            ? Effect.fail(new CatalogUnreachable({ cause: "test" }))
            : Effect.succeed(covers.get(url) ?? null)
        }),
    }),
    Layer.succeed(Spotify, {
      status: spotifyStatus,
      connect: (clientId, secret) =>
        Redacted.value(secret) === "right"
          ? setSpotify({ state: "connected", clientId })
          : new SignInFailed({ reason: "wrong login" }),
      disconnect: setSpotify({ state: "not connected", clientId: null }),
      track: (id) => askSpotify(`id ${id}`, () => spotifyCatalog.find((track) => track.id === id) ?? null),
      byIsrc: (isrc) => askSpotify(`isrc ${isrc}`, () => spotifyCatalog.filter(({ tags }) => tags.isrc === isrc)),
    }),
    Layer.succeed(RekordboxReader, {
      read: (since) =>
        Effect.suspend((): Effect.Effect<RekordboxReading, RekordboxUnreadable> => {
          if (rekordbox === "stuck") return Effect.never
          if (rekordbox === "unreadable") return Effect.fail(new RekordboxUnreadable({ cause: "test" }))
          if (rekordbox === "absent") return Effect.succeed({ state: "absent" })
          const stamp = rekordbox.join("\n")
          return Effect.succeed(since === stamp ? { state: "unchanged" } : { state: "read", stamp, paths: rekordbox })
        }),
    }),
    TestLayer,
  )
  // Built once, so the native fake keeps its tags and counts across app restarts.
  const faked = yield* Layer.build(fakes)
  const identity = Context.get(faked, FakeIdentity)
  const trashFiles = join(Context.get(faked, TestTrash).dataHome, "Trash", "files")
  const engine = options.native
    ? Context.get(yield* Layer.build(NativeIdentityLive), IdentityEngine)
    : Context.get(faked, IdentityEngine)
  const disk = Context.get(faked, MuseFs)
  let damagesAudio = false
  let afterCoverWrite = () => {}
  let beforeMove: (from: string, to: string) => Effect.Effect<void, FileMoveFailed> = () => Effect.void
  let writesLeft = Infinity
  let awake: Promise<void> = Promise.resolve()
  let run: { crashed: boolean } = { crashed: false }

  const appendDamage = (path: string) => Effect.sync(() => appendFileSync(path, "damage"))

  /** What one run of the app sees. Once it has crashed, nothing it does reaches the disk. */
  const edgesOfOneRun = () => {
    const self: { crashed: boolean } = { crashed: false }
    run = self
    const write = <A, E>(effect: Effect.Effect<A, E>) =>
      Effect.suspend(() => {
        if (writesLeft <= 0) self.crashed = true
        if (self.crashed) return Effect.never
        writesLeft -= 1
        return effect
      })
    return faked.pipe(
      Context.add(IdentityEngine, {
        ...engine,
        writeCover: (path, mime, bytes) =>
          write(
            engine
              .writeCover(path, mime, bytes)
              .pipe(Effect.tap(() => (damagesAudio ? appendDamage(path) : Effect.void)))
              .pipe(Effect.tap(() => Effect.sync(afterCoverWrite))),
          ),
        removeCover: (path) => write(engine.removeCover(path)),
        convertWavToAiff: (source, dest) => write(engine.convertWavToAiff(source, dest)),
        writeTags: (path, tags) =>
          write(Effect.tap(engine.writeTags(path, tags), () => (damagesAudio ? appendDamage(path) : Effect.void))),
      }),
      Context.add(MuseFs, {
        ...disk,
        exists: (path) =>
          Effect.andThen(
            Effect.promise(() => awake),
            disk.exists(path),
          ),
        // A heartbeat isn't one of the writes a test counts.
        writeAtomic: (path, contents) =>
          path.endsWith("/writer.yaml")
            ? Effect.suspend(() => (self.crashed ? Effect.never : disk.writeAtomic(path, contents)))
            : write(disk.writeAtomic(path, contents)),
        copyFile: (from, to) => write(disk.copyFile(from, to)),
        remove: (path) => write(disk.remove(path)),
        move: (from, to) => Effect.andThen(beforeMove(from, to), write(disk.move(from, to))),
        replace: (from, to) => Effect.andThen(beforeMove(from, to), write(disk.replace(from, to))),
      }),
    )
  }

  let app: Scope.Closeable | null = null
  const stop = Effect.suspend(() => (app ? Scope.close(app, Exit.void) : Effect.void))
  let sessions = 0
  const running = new Set<string>()
  const serve = Effect.fnUntraced(function* (scope: Scope.Closeable, stateFile: string, name: string) {
    const session = `run-${++sessions}`
    running.add(session)
    const edges = edgesOfOneRun()
    const machine = yield* Layer.buildWithScope(
      machineStateLayer(join(root, stateFile), { name, session, isRunning: (other) => running.has(other) }),
      scope,
    ).pipe(Effect.provideContext(faked))
    const server = yield* Layer.buildWithScope(MuseServerLayer, scope).pipe(
      Effect.provideContext(Context.merge(edges, machine)),
    )
    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => void running.delete(session)),
    )
    return yield* RpcTest.makeClient(MuseRpcs).pipe(Effect.provideContext(server), Scope.provide(scope))
  })
  const start = Effect.gen(function* () {
    const scope = yield* Scope.make()
    app = scope
    return yield* serve(scope, "machine.json", "Studio")
  })
  yield* Effect.addFinalizer(() => stop)
  let client = yield* start

  const currentInbox = Effect.suspend(() => client.WatchInbox().pipe(Stream.take(1), Stream.runCollect)).pipe(
    Effect.map(([first]): InboxState => {
      if (!first) throw new Error("WatchInbox sent nothing")
      return first
    }),
  )

  const writerOf = (client: Effect.Success<typeof start>) =>
    Effect.map(client.WatchWriter().pipe(Stream.take(1), Stream.runCollect), ([first]) => first ?? null)

  const emit = (path: string) => {
    for (const queue of events) Queue.offerUnsafe(queue, path)
  }
  const abs = (path: string) => join(vault, path)

  return {
    root,
    vault,
    identity,
    /** The native module the app is using: the fake one unless asked otherwise. */
    engine,
    /** Makes every cover and tag write damage the audio too, as a bug in the native module could. */
    damageAudio: () => {
      damagesAudio = true
    },
    /** Runs while a new cover is in the copy but not yet in the file. */
    onCoverWrite: (hook: () => void) => {
      afterCoverWrite = hook
    },
    /** Runs before every file move, and can refuse it. */
    onMove: (hook: typeof beforeMove) => {
      beforeMove = hook
    },
    get client() {
      return client
    },
    /** Opens the harness vault and returns once the domain is watching it. */
    open: Effect.suspend(() => client.OpenVault({ path: vault })),
    /** Quits and starts the app again, in the same machine and vault. */
    restart: Effect.gen(function* () {
      yield* stop
      client = yield* start
    }),
    stop,
    /** The app dies instead of making this many more writes, then one. Pair with `recover`. */
    crashAfterWrites: (count: number) => {
      writesLeft = count
    },
    /** Whether it has tried the write it died on, so everything before that is on the disk. */
    hasCrashed: () => run.crashed,
    /** Starts the app again after a crash, which ran no shutdown code. */
    recover: Effect.gen(function* () {
      run.crashed = true
      running.clear()
      writesLeft = Infinity
      client = yield* start
    }),
    /** Another run of Muse on the same folder, as if Syncthing were instant. */
    also: Effect.fnUntraced(function* (name: string, stateFile = `${name}.json`) {
      const scope = yield* Scope.make()
      const before = run
      const client = yield* serve(scope, stateFile, name)
      run = before
      const stop = Scope.close(scope, Exit.void)
      yield* Effect.addFinalizer(() => stop)
      return { client, writer: writerOf(client), stop }
    }),
    writer: Effect.suspend(() => writerOf(client)),
    currentInbox,
    coldStorage: Effect.suspend(() => client.WatchColdStorage().pipe(Stream.take(1), Stream.runCollect)).pipe(
      Effect.map(([first]) => first ?? []),
    ),
    library: Effect.suspend(() => client.WatchLibrary().pipe(Stream.take(1), Stream.runCollect)).pipe(
      Effect.map(([first]) => first ?? []),
    ),
    history: Effect.suspend(() => client.WatchHistory().pipe(Stream.take(1), Stream.runCollect)).pipe(
      Effect.map(([first]) => first ?? []),
    ),

    chooseNext: (path: string | null) => {
      chosenFolder = path
    },
    /** Beatport's answers. */
    beatport: {
      /** The password is "right". */
      signIn: Effect.suspend(() => client.SignIn({ username: "noor", password: "right" })),
      set: setBeatport,
      /** What it has, and what a search finds if that isn't all of it. */
      has: (tracks: readonly CatalogTrack[], found: readonly CatalogTrack[] | null = null) => {
        catalog = tracks
        searchResults = found
      },
      cover: (url: string, bytes: Uint8Array) => void covers.set(url, bytes),
      goDown: (isDown: boolean) => {
        isBeatportDown = isDown
      },
      coversDown: (isDown: boolean) => {
        areCoversDown = isDown
      },
      /** Runs before each answer. */
      onAsk: (hook: Effect.Effect<void>) => {
        onAsk = hook
      },
      asked,
    },
    /** Spotify's answers. */
    spotify: {
      /** The secret is "right". */
      connect: Effect.suspend(() => client.ConnectSpotify({ clientId: "my-app", secret: "right" })),
      set: setSpotify,
      has: (tracks: readonly CatalogTrack[]) => {
        spotifyCatalog = tracks
      },
      goDown: (isDown: boolean) => {
        isSpotifyDown = isDown
      },
      asked: spotifyAsked,
    },
    /** Vault paths, or whole ones, that rekordbox on this Mac has. */
    setRekordbox: (next: typeof rekordbox) => {
      rekordbox = typeof next === "string" ? next : next.map((path) => (path.startsWith("/") ? path : abs(path)))
    },
    watcherStarts: () => watchers,

    abs,
    exists: (path: string) => existsSync(abs(path)),
    /** What is in the OS Trash, which in tests is a temp folder. */
    trashed: () => (existsSync(trashFiles) ? readdirSync(trashFiles).sort() : []),
    trashedPath: (name: string) => join(trashFiles, name),
    list: (path: string) => readdirSync(abs(path)).sort(),
    read: (path: string) => readFileSync(abs(path), "utf8"),
    /** All YAML under `.muse/works`, joined. */
    works: () =>
      existsSync(abs(".muse/works"))
        ? readdirSync(abs(".muse/works")).map((name) => readFileSync(abs(`.muse/works/${name}`), "utf8"))
        : [],
    /** Writes without a watcher event, as if it happened while the app was closed. */
    place: (path: string, contents: string | { freq: number }) => {
      mkdirSync(dirname(abs(path)), { recursive: true })
      if (typeof contents === "string") writeFileSync(abs(path), contents)
      else writeSineWav(abs(path), { freq: contents.freq, seconds: 0.05 })
    },
    emit: (path: string) => emit(abs(path)),
    move: (from: string, to: string, reported: "in order" | "arrival first" = "in order") => {
      mkdirSync(dirname(abs(to)), { recursive: true })
      renameSync(abs(from), abs(to))
      const paths = [abs(from), abs(to)]
      for (const path of reported === "in order" ? paths : paths.reverse()) emit(path)
    },
    remove: (path: string) => {
      rmSync(abs(path), { recursive: true, force: true })
      emit(abs(path))
    },
    breathe,
    /**
     * All of it at once. A machine that sleeps gets nothing done meanwhile, whatever timers are due.
     * With `settle: false` the test acts the moment it wakes, before anything due gets a turn.
     */
    sleep: (millis: number, { settle = true }: { readonly settle?: boolean } = {}) =>
      Effect.gen(function* () {
        yield* breathe()
        let wake = () => {}
        awake = new Promise((done) => (wake = done))
        yield* TestClock.adjust(millis)
        wake()
        if (settle) yield* breathe()
      }),
    /** Passes time on the test clock, giving real file I/O a moment either side. */
    pass: (millis: number) => breathe().pipe(Effect.andThen(TestClock.adjust(millis)), Effect.andThen(breathe())),
    /** Lets time pass until the Inbox looks right, and returns it. */
    inboxWhen: (check: (state: InboxState) => boolean) =>
      Effect.gen(function* () {
        let last: InboxState | null = null
        for (let turn = 0; turn < 150; turn++) {
          last = yield* currentInbox
          // Nothing can be approved before the Library has been read.
          if (check(last) && (!last.vault || last.libraryLeft === 0)) return last
          yield* TestClock.adjust(500)
          yield* breathe()
        }
        throw new Error(`Inbox never looked right. Last: ${JSON.stringify(last, null, 2)}`)
      }),
  }
})

export type Harness = Effect.Success<ReturnType<typeof makeHarness>>

/** Runs a test against a fresh machine with an empty vault folder that is not open yet. */
export const withHarness = <A, E>(
  body: (muse: Harness) => Effect.Effect<A, E, Scope.Scope>,
  options: HarnessOptions = {},
) => Effect.scoped(Effect.flatMap(makeHarness(options), body))

export const names = (state: InboxState): string[] => state.tracks.map((track) => track.fileName).sort()
