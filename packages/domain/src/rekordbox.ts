import { Clock, Effect, Schema, Semaphore, Stream, SubscriptionRef } from "effect"
import { basename, dirname, join } from "node:path"
import { ChangeFailed, NotReady, type RekordboxMac, type RekordboxUse } from "@muse/contract"
import { parse, stringify } from "yaml"

import { MuseFs, type FileInfo } from "./fs.ts"
import { MachineState, RekordboxReader } from "./ports.ts"
import { type Vault, withoutRoot } from "./vault.ts"

/** How often this Mac's rekordbox, and the other Macs' files, are looked at. */
export const REKORDBOX_MILLIS = 30_000

/** How often a Mac whose rekordbox didn't change says so. */
export const CHECK_IN_MILLIS = 10 * 60_000

const STATUS_FILE = /^(?!.*\.sync-conflict-)[^.].*\.yaml$/

/** What follows the machine's name. */
const NAME_END = /(-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})?\.yaml$/

const Status = Schema.Struct({
  machine: Schema.String,
  /** `paths` is what was last known when the database couldn't be read. */
  state: Schema.Literals(["read", "unreadable"]),
  /** When the database was last read. In this file, so it never arrives before the paths that go with it. */
  checkedIn: Schema.NullOr(Schema.String.check(Schema.makeFilter((at: string) => !Number.isNaN(Date.parse(at))))),
  /** Relative to the vault root (ADR-0020). */
  paths: Schema.Array(Schema.String),
})
type Status = typeof Status.Type

const decodeStatus = Schema.decodeUnknownEffect(Status)

const saysTheSame = (a: Status, b: Status): boolean =>
  a.machine === b.machine && a.state === b.state && Bun.deepEquals(a.paths, b.paths)

/** A folder, and where in the vault it is. */
type Root = { readonly at: string; readonly prefix: string }

/** What one Mac said, with its paths ready to look up. */
type Machine = Pick<Status, "machine" | "state"> & {
  readonly id: string
  /** Null when never, Infinity for this Mac, which is looked at before every swap. */
  readonly checkedIn: number | null
  readonly keys: ReadonlySet<string>
}

/** A Library path, and when this machine first saw a file there. */
type Place = { readonly path: string; readonly since: number }

type Seen = {
  /** False until this Mac's rekordbox has been looked at once. */
  readonly isChecked: boolean
  readonly machines: readonly Machine[]
}

/** The disk finds a file however its name is cased or composed, so rekordbox may spell it differently. */
const keyOf = (path: string): string => path.normalize("NFC").toLowerCase()

const toMachine = (id: string, { machine, state, paths }: Status, checkedIn: number | null): Machine => ({
  id,
  machine,
  state,
  checkedIn,
  keys: new Set(paths.map(keyOf)),
})

const unique = (names: readonly string[]): string[] => [...new Set(names)].sort()

const useIn = ({ isChecked, machines }: Seen, places: readonly Place[]): RekordboxUse => {
  const paths = places.map(({ path }) => path)
  const owners = machines.filter(({ keys }) => paths.some((path) => keys.has(keyOf(path))))
  const unreadable = unique(machines.filter(({ state }) => state === "unreadable").map(({ machine }) => machine))
  // It may have imported the file after it last said what it has.
  const isBehind = ({ checkedIn, keys }: Machine) =>
    places.some(({ path, since }) => (checkedIn ?? -1) <= since && checkedIn !== Infinity && !keys.has(keyOf(path)))
  const behind = unique(machines.filter((mac) => mac.state === "read" && isBehind(mac)).map(({ machine }) => machine))
  const isUnsure = unreadable.length > 0 || behind.length > 0 ? "unknown" : "clear"
  return {
    state: owners.length > 0 ? "imported" : isChecked ? isUnsure : "checking",
    machines: unique(owners.map(({ machine }) => machine)),
    unreadable,
    behind,
    paths: paths.filter((path) => owners.some(({ keys }) => keys.has(keyOf(path)))),
  }
}

/**
 * Reads which files this Mac's rekordbox has, shares them in `.muse/rekordbox`, and joins that with
 * what the other Macs shared there (ADR-0020). A reader does it too: only it knows its rekordbox.
 */
export const openRekordbox = (vault: Vault) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const reader = yield* RekordboxReader
    const { me } = yield* MachineState
    const dir = join(vault.museDir, "rekordbox")
    // The name too: a Mac set up from another's backup has the same id.
    const ownName = `${me.name.replace(/[^\p{L}\p{N}-]+/gu, "-")}-${me.id}.yaml`
    const seen = yield* SubscriptionRef.make<Seen>({ isChecked: false, machines: [] })
    const oneAtATime = yield* Semaphore.make(1)

    let stamp: string | null = null
    let own: Status | null = null
    /** What this Mac's file holds. */
    let written: Status | null = null
    const others = new Map<string, { readonly info: FileInfo | null; readonly machine: Machine }>()

    const readStatus = (name: string) =>
      fs.readText(join(dir, name)).pipe(
        Effect.flatMap((text) => Effect.try({ try: () => parse(text) as unknown, catch: String })),
        Effect.flatMap(decodeStatus),
      )

    /** Null for a path outside the vault. */
    const within = (roots: readonly Root[], path: string): string | null => {
      const parts = path.split("/")
      for (const { at, prefix } of roots) {
        const depth = at.split("/").length
        if (parts.length > depth && keyOf(parts.slice(0, depth).join("/")) === keyOf(at)) {
          return (prefix + parts.slice(depth).join("/")).normalize("NFC")
        }
      }
      return null
    }

    const real = (path: string) => fs.realPath(path).pipe(Effect.catch(() => Effect.succeed(path)))

    const toVaultPaths = Effect.fnUntraced(function* (paths: readonly string[]) {
      const roots: readonly Root[] = [
        { at: vault.root, prefix: "" },
        { at: yield* real(vault.root), prefix: "" },
        { at: yield* real(vault.library), prefix: `${basename(vault.library)}/` },
      ]
      // A folder elsewhere may be a link into the vault.
      const elsewhere = unique(paths.filter((path) => within(roots, path) === null).map((path) => dirname(path)))
      const links = new Map(
        yield* Effect.forEach(elsewhere, (folder) => Effect.map(real(folder), (found) => [folder, found] as const), {
          concurrency: 8,
        }),
      )
      return unique(
        paths.flatMap((path) => {
          const folder = links.get(dirname(path))
          return within(roots, folder === undefined ? path : join(folder, basename(path))) ?? []
        }),
      )
    })

    const readOwn = Effect.fnUntraced(function* () {
      const saved = own ?? (yield* readStatus(ownName).pipe(Effect.catch(() => Effect.succeed(null))))
      if (!own) written = saved
      const machine = me.name
      // Before reading: what is imported meanwhile may be missing from it.
      const checkedIn = new Date(yield* Clock.currentTimeMillis).toISOString()
      const next = yield* reader.read(stamp).pipe(
        Effect.flatMap((reading) =>
          Effect.gen(function* () {
            if (reading.state === "unchanged")
              return { machine, state: "read" as const, checkedIn, paths: saved?.paths ?? [] }
            const paths = reading.state === "read" ? yield* toVaultPaths(reading.paths) : []
            stamp = reading.state === "read" ? reading.stamp : null
            return { machine, state: "read" as const, checkedIn, paths }
          }),
        ),
        Effect.tapError((error) => Effect.logWarning("rekordbox", error)),
        Effect.catch(() =>
          Effect.succeed({
            machine,
            state: "unreadable" as const,
            checkedIn: saved?.checkedIn ?? null,
            paths: saved?.paths ?? [],
          }),
        ),
      )
      own = next
    })

    const share = Effect.fnUntraced(function* () {
      if (!own) return
      const isDue =
        !written ||
        !saysTheSame(own, written) ||
        // Either way round, in case the clock was set back.
        Math.abs(Date.parse(own.checkedIn ?? "") - Date.parse(written.checkedIn ?? "")) >= CHECK_IN_MILLIS
      if (!isDue && (yield* fs.exists(join(dir, ownName)))) return
      // A machine without rekordbox has nothing to say.
      if (!written && stamp === null && own.state === "read") return
      // An unplugged drive must not be recreated as a folder.
      if (!(yield* fs.exists(vault.museDir))) return
      const now = own
      yield* fs.writeAtomic(join(dir, ownName), stringify(now)).pipe(
        Effect.tap(() => Effect.sync(() => (written = now))),
        Effect.catch((error) => Effect.logWarning("Sharing rekordbox status", error)),
      )
    })

    const readOthers = Effect.fnUntraced(function* () {
      const listed = (yield* fs.exists(dir)) ? yield* fs.readDir(dir) : []
      const names = listed.filter((name) => STATUS_FILE.test(name) && name !== ownName)
      for (const name of [...others.keys()]) if (!names.includes(name)) others.delete(name)
      for (const name of names) {
        const info = yield* fs.stat(join(dir, name))
        const known = others.get(name)
        if (known?.info && known.info.size === info.size && known.info.mtimeMs === info.mtimeMs) continue
        const now = yield* Clock.currentTimeMillis
        const said = yield* readStatus(name).pipe(
          // A clock that is ahead must not vouch for what comes later.
          Effect.map((status) =>
            toMachine(name, status, status.checkedIn === null ? null : Math.min(Date.parse(status.checkedIn), now)),
          ),
          // It is looked at every turn until it can be read; once is enough to say so.
          Effect.tapError((error) =>
            known && !known.info ? Effect.void : Effect.logWarning(`rekordbox status ${name}`, error),
          ),
          Effect.catch(() => Effect.succeed(null)),
        )
        others.set(name, {
          // One that couldn't be read is tried again.
          info: said && info,
          machine: said ?? {
            id: name,
            checkedIn: known?.machine.checkedIn ?? null,
            machine: known?.machine.machine ?? name.replace(NAME_END, ""),
            state: "unreadable",
            // Whatever it said last still counts.
            keys: known?.machine.keys ?? new Set(),
          },
        })
      }
    })

    let shownOwn: { readonly status: Status; readonly machine: Machine } | null = null

    const check = oneAtATime.withPermits(1)(
      Effect.gen(function* () {
        yield* readOwn()
        yield* share()
        const hadOthers = yield* readOthers().pipe(
          Effect.as(true),
          Effect.tapError((error) => Effect.logWarning("rekordbox status", error)),
          Effect.catch(() => Effect.succeed(false)),
        )
        if (own && !(shownOwn && saysTheSame(own, shownOwn.status))) {
          shownOwn = { status: own, machine: toMachine(ownName, own, Infinity) }
        }
        const machines = [shownOwn!.machine, ...[...others.values()].map(({ machine }) => machine)]
        if (!hadOthers)
          machines.push({ id: "", checkedIn: null, machine: "another Mac", state: "unreadable", keys: new Set() })
        const before = yield* SubscriptionRef.get(seen)
        const same =
          before.isChecked &&
          before.machines.length === machines.length &&
          before.machines.every((machine, at) => Bun.deepEquals(machine, machines[at]))
        if (!same) yield* SubscriptionRef.set(seen, { isChecked: true, machines })
      }),
    )

    yield* check.pipe(
      Effect.tapCause((cause) => Effect.logWarning("rekordbox", cause)),
      Effect.catchCause(() => Effect.void),
      Effect.andThen(Effect.sleep(REKORDBOX_MILLIS)),
      Effect.forever,
      Effect.forkScoped,
    )

    return {
      /** Looks again now, instead of at the next turn. */
      check,
      useOf: (places: readonly Place[]) => Effect.map(SubscriptionRef.get(seen), (now) => useIn(now, places)),
      macs: Stream.map(SubscriptionRef.changes(seen), ({ machines }): readonly RekordboxMac[] =>
        machines
          // This Mac only when it has rekordbox.
          .filter(({ id }) => id !== "" && (id !== ownName || written !== null))
          .map(({ id, machine, state, checkedIn }) => ({
            id,
            name: machine,
            thisMac: id === ownName,
            isReadable: state === "read",
            lastCheckIn: checkedIn === null || checkedIn === Infinity ? null : new Date(checkedIn).toISOString(),
          })),
      ),
      forget: Effect.fnUntraced(function* (id: string) {
        if (!others.has(id)) return yield* new NotReady({ path: "", reason: "Muse doesn’t know that Mac any more." })
        yield* fs
          .remove(join(dir, id))
          .pipe(Effect.mapError(({ cause }) => new ChangeFailed({ path: "", reason: withoutRoot(vault, cause) })))
        yield* check
      }),
      changes: SubscriptionRef.changes(seen),
    }
  })

export type Rekordbox = Effect.Success<ReturnType<typeof openRekordbox>>
