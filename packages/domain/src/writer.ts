import { Clock, Effect, Schema, Semaphore, SubscriptionRef } from "effect"
import { join } from "node:path"
import { ChangeFailed, NotWriter, WriterBusy, type WriterStatus } from "@muse/contract"
import { parse, stringify } from "yaml"

import { MuseFs } from "./fs.ts"
import { MachineState } from "./ports.ts"
import type { Vault } from "./vault.ts"

/** How often the lock is looked at. */
export const TICK_MILLIS = 15_000

/** How often the Writer checks in. */
export const HEARTBEAT_MILLIS = 60_000

/** A lock this old may be taken over. */
export const STALE_MILLIS = 5 * 60_000

/** A Writer that could not check in for this long stops, before anyone else may take over. */
export const LAPSE_MILLIS = 4 * 60_000

/** How long a lapsed Writer waits for Syncthing to bring news of a takeover before it carries on. */
export const RESUME_MILLIS = 60_000

const CONFLICT_COPY = /^writer\.sync-conflict-.*\.yaml$/

const Lock = Schema.Struct({
  /** Goes up with every change of Writer. Of two machines that both think they are it, the higher wins. */
  term: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER - 1 })),
  id: Schema.String,
  name: Schema.String,
  /** One run of Muse on that machine. */
  session: Schema.String,
  claimed: Schema.String,
  checkedIn: Schema.String.check(Schema.makeFilter((at: string) => !Number.isNaN(Date.parse(at)))),
  released: Schema.Boolean,
})
type Lock = typeof Lock.Type

const decodeLock = Schema.decodeUnknownEffect(Lock)

type Found = { readonly lock: Lock } | "none" | "unreadable"

/** Both machines must agree on this. The earlier of two equal claims wins: a late joiner never ousts anyone. */
const outranks = (a: Lock, b: Lock): boolean => {
  if (a.term !== b.term) return a.term > b.term
  if (a.claimed !== b.claimed) return a.claimed < b.claimed
  if (a.id !== b.id) return a.id < b.id
  return a.session < b.session
}

/** A session is a process id, so it only means something together with its machine. */
const isSameRun = (a: Pick<Lock, "id" | "name" | "session">, b: typeof a): boolean =>
  a.id === b.id && a.name === b.name && a.session === b.session

const iso = (millis: number): string => new Date(millis).toISOString()

/**
 * Keeps `.muse/writer.yaml` (ADR-0020). Becomes the Writer if nobody is, and otherwise watches
 * whoever is. Closing the scope lets go of the lock.
 */
export const openWriter = (vault: Vault) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const machine = yield* MachineState
    const { me } = machine
    const file = join(vault.museDir, "writer.yaml")
    const oneAtATime = yield* Semaphore.make(1)

    /** The lock this run holds, as last written. Null on a reader. */
    let held: Lock | null = null
    let lastBeat = 0
    /** When a lapsed Writer may carry on. */
    let resumeAt: number | null = null
    let seen: { readonly key: string; readonly at: number } | null = null

    const status = yield* SubscriptionRef.make<WriterStatus>({
      role: "reader",
      resuming: false,
      holder: null,
      lastCheckIn: null,
      canTakeOver: false,
    })

    const read: Effect.Effect<Found> = Effect.gen(function* () {
      if (!(yield* fs.exists(file))) return "none" as const
      const text = yield* fs.readText(file)
      const raw = yield* Effect.try({ try: () => parse(text) as unknown, catch: () => "unreadable" as const })
      return { lock: yield* decodeLock(raw) }
    }).pipe(Effect.catch(() => Effect.succeed("unreadable" as const)))

    const write = Effect.fnUntraced(function* (lock: Lock) {
      // An unplugged drive must not be recreated as a folder.
      if (!(yield* fs.exists(vault.root))) return yield* new ChangeFailed({ path: "", reason: "The vault is missing." })
      yield* fs
        .writeAtomic(file, stringify(lock))
        .pipe(Effect.mapError(({ cause }) => new ChangeFailed({ path: "", reason: cause })))
    })

    const hold = Effect.fnUntraced(function* (lock: Lock) {
      const now = yield* Clock.currentTimeMillis
      const next = { ...lock, ...me, checkedIn: iso(now), released: false }
      yield* write(next)
      held = next
      lastBeat = now
      resumeAt = null
    })

    const claim = Effect.fnUntraced(function* (found: Found) {
      const now = iso(yield* Clock.currentTimeMillis)
      const term = typeof found === "string" ? 1 : found.lock.term + 1
      yield* hold({ ...me, term, claimed: now, checkedIn: now, released: false })
    })

    /** Held by this run, or by one on this machine that died without letting go. */
    const isMine = (found: Found): found is { readonly lock: Lock } => {
      if (typeof found === "string" || found.lock.released) return false
      const { id, name, session } = found.lock
      // The name too: a Mac set up from another's backup has the same id.
      if (id !== me.id || name !== me.name) return false
      return session === me.session || !machine.isRunning(session)
    }

    const isFree = (found: Found) => found === "none" || (found !== "unreadable" && found.lock.released)

    /** When the holder last checked in, trusting neither a clock that is ahead nor a damaged file. */
    const checkIn = Effect.fnUntraced(function* (found: Found, now: number) {
      const key = typeof found === "string" ? found : JSON.stringify(found.lock)
      if (seen?.key !== key) seen = { key, at: now }
      const said =
        typeof found === "string"
          ? yield* fs.stat(file).pipe(
              Effect.map(({ mtimeMs }) => mtimeMs),
              Effect.catch(() => Effect.succeed(now)),
            )
          : Date.parse(found.lock.checkedIn)
      return Math.min(said, seen.at)
    })

    const publish = Effect.fnUntraced(function* (found: Found) {
      const now = yield* Clock.currentTimeMillis
      const last = yield* checkIn(found, now)
      const free = isFree(found)
      const next: WriterStatus = held
        ? { role: "writer", resuming: false, holder: null, lastCheckIn: held.checkedIn, canTakeOver: false }
        : {
            role: "reader",
            resuming: resumeAt !== null,
            holder:
              free || typeof found === "string"
                ? null
                : { name: found.lock.name, thisMachine: found.lock.id === me.id && found.lock.name === me.name },
            lastCheckIn: free ? null : iso(last),
            canTakeOver: resumeAt === null && (free || now - last >= STALE_MILLIS),
          }
      const before = yield* SubscriptionRef.get(status)
      if (JSON.stringify(before) !== JSON.stringify(next)) yield* SubscriptionRef.set(status, next)
      return next
    })

    const clearConflicts = Effect.gen(function* () {
      for (const name of yield* fs.readDir(vault.museDir)) {
        if (CONFLICT_COPY.test(name)) yield* fs.remove(join(vault.museDir, name))
      }
    }).pipe(Effect.ignore)

    const attempt = <E>(effect: Effect.Effect<void, E>) =>
      effect.pipe(
        Effect.tapError((error) => Effect.logWarning("Writer lock", error)),
        Effect.ignore,
      )

    /** Compares the lock on disk with what this run believes, and acts on the difference. */
    const tick = Effect.gen(function* () {
      const found = yield* read
      const now = yield* Clock.currentTimeMillis
      if (held) {
        const mine = held
        if (typeof found !== "string" && !isSameRun(found.lock, mine) && outranks(found.lock, mine)) {
          held = null
        } else if (now - lastBeat >= LAPSE_MILLIS) {
          // Asleep or unable to write: another machine may have taken over, and Syncthing not said so yet.
          held = null
          resumeAt = now + RESUME_MILLIS
        } else if (!isMine(found) || now - lastBeat >= HEARTBEAT_MILLIS) {
          yield* attempt(Effect.andThen(hold(mine), clearConflicts))
        }
      } else if (resumeAt !== null) {
        if (!isMine(found)) resumeAt = null
        else if (now >= resumeAt) yield* attempt(hold(found.lock))
      }
      return yield* publish(held ? { lock: held } : found)
    })

    const begin = Effect.gen(function* () {
      const found = yield* read
      const now = yield* Clock.currentTimeMillis
      if (isFree(found)) yield* attempt(claim(found))
      else if (isMine(found)) {
        if (now - Date.parse(found.lock.checkedIn) < LAPSE_MILLIS) yield* attempt(hold(found.lock))
        else resumeAt = now + RESUME_MILLIS
      }
      yield* publish(held ? { lock: held } : found)
    })

    const letGo = Effect.gen(function* () {
      const mine = held
      if (!mine) return
      held = null
      const found = yield* read
      if (typeof found === "string" || !isSameRun(found.lock, mine)) return
      yield* attempt(write({ ...mine, released: true }))
    })

    const alone = <A, E>(effect: Effect.Effect<A, E>) => oneAtATime.withPermits(1)(Effect.uninterruptible(effect))

    yield* Effect.addFinalizer(() => alone(letGo))
    yield* alone(begin)
    yield* Effect.sleep(TICK_MILLIS).pipe(Effect.andThen(alone(tick)), Effect.forever, Effect.forkScoped)

    return {
      role: Effect.sync((): WriterStatus["role"] => (held ? "writer" : "reader")),
      changes: SubscriptionRef.changes(status),
      /** Checks the disk too, so a takeover is noticed before the next change rather than after it. */
      ensure: Effect.flatMap(alone(tick), ({ role }) => (role === "writer" ? Effect.void : new NotWriter())),
      takeOver: alone(
        Effect.gen(function* () {
          const now = yield* tick
          if (now.role === "writer") return
          if (!now.canTakeOver) return yield* new WriterBusy({ holder: now.holder?.name ?? null })
          yield* claim(yield* read)
          yield* publish({ lock: held! })
        }),
      ),
    }
  })

export type Writer = Effect.Success<ReturnType<typeof openWriter>>

const CACHE_PATTERN = "/.muse/cache.sqlite*"

/**
 * Keeps this machine's cache out of Syncthing. `.stignore` itself never syncs, so readers write it
 * too. The first matching line wins there, so this one goes on top.
 */
export const ignoreCache = (vault: Vault) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const file = join(vault.root, ".stignore")
    const text = (yield* fs.exists(file)) ? yield* fs.readText(file) : ""
    if (text.split("\n").some((line) => line.trim() === CACHE_PATTERN)) return
    yield* fs.writeAtomic(file, `// Muse: each machine builds its own.\n${CACHE_PATTERN}\n${text && `\n${text}`}`)
  }).pipe(Effect.catch((error) => Effect.logWarning(".stignore", error)))
