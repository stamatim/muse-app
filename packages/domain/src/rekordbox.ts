import { Effect, Schema, Semaphore, SubscriptionRef } from "effect"
import { basename, dirname, join } from "node:path"
import type { RekordboxUse } from "@muse/contract"
import { parse, stringify } from "yaml"

import { MuseFs, type FileInfo } from "./fs.ts"
import { MachineState, RekordboxReader } from "./ports.ts"
import type { Vault } from "./vault.ts"

/** How often this Mac's rekordbox, and the other Macs' files, are looked at. */
export const REKORDBOX_MILLIS = 30_000

const STATUS_FILE = /^(?!.*\.sync-conflict-)[^.].*\.yaml$/

const Status = Schema.Struct({
  machine: Schema.String,
  /** `paths` is what was last known when the database couldn't be read. */
  state: Schema.Literals(["read", "unreadable"]),
  /** Relative to the vault root (ADR-0020). */
  paths: Schema.Array(Schema.String),
})
type Status = typeof Status.Type

const decodeStatus = Schema.decodeUnknownEffect(Status)

/** What one Mac said, with its paths ready to look up. */
type Machine = Pick<Status, "machine" | "state"> & { readonly keys: ReadonlySet<string> }

type Seen = {
  /** False until this Mac's rekordbox has been looked at once. */
  readonly isChecked: boolean
  readonly machines: readonly Machine[]
}

/** The disk finds a file however its name is cased or composed, so rekordbox may spell it differently. */
const keyOf = (path: string): string => path.normalize("NFC").toLowerCase()

const toMachine = ({ machine, state, paths }: Status): Machine => ({
  machine,
  state,
  keys: new Set(paths.map(keyOf)),
})

const unique = (names: readonly string[]): string[] => [...new Set(names)].sort()

const useIn = ({ isChecked, machines }: Seen, paths: readonly string[]): RekordboxUse => {
  const owners = machines.filter(({ keys }) => paths.some((path) => keys.has(keyOf(path))))
  const unreadable = unique(machines.filter(({ state }) => state === "unreadable").map(({ machine }) => machine))
  const isUnsure = unreadable.length > 0 ? "unknown" : "clear"
  return {
    state: owners.length > 0 ? "imported" : isChecked ? isUnsure : "checking",
    machines: unique(owners.map(({ machine }) => machine)),
    unreadable,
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
    /** Null when the file doesn't hold `own` yet. */
    let written: Status | null = null
    const others = new Map<string, { readonly info: FileInfo; readonly machine: Machine }>()

    const readStatus = (name: string) =>
      fs.readText(join(dir, name)).pipe(
        Effect.flatMap((text) => Effect.try({ try: () => parse(text) as unknown, catch: String })),
        Effect.flatMap(decodeStatus),
      )

    /** Null for a path outside the vault. */
    const within = (roots: readonly string[], path: string): string | null => {
      const parts = path.split("/")
      for (const root of roots) {
        const depth = root.split("/").length
        if (parts.length > depth && keyOf(parts.slice(0, depth).join("/")) === keyOf(root)) {
          return parts.slice(depth).join("/").normalize("NFC")
        }
      }
      return null
    }

    const toVaultPaths = Effect.fnUntraced(function* (paths: readonly string[]) {
      const realRoot = yield* fs.realPath(vault.root).pipe(Effect.catch(() => Effect.succeed(vault.root)))
      const roots = unique([vault.root, realRoot])
      // A folder elsewhere may be a link into the vault.
      const elsewhere = unique(paths.filter((path) => within(roots, path) === null).map((path) => dirname(path)))
      const real = new Map(
        yield* Effect.forEach(
          elsewhere,
          (folder) =>
            fs.realPath(folder).pipe(
              Effect.catch(() => Effect.succeed(folder)),
              Effect.map((found) => [folder, found] as const),
            ),
          { concurrency: 8 },
        ),
      )
      return unique(
        paths.flatMap((path) => {
          const folder = real.get(dirname(path))
          return within(roots, folder === undefined ? path : join(folder, basename(path))) ?? []
        }),
      )
    })

    const readOwn = Effect.fnUntraced(function* () {
      const saved = own ?? (yield* readStatus(ownName).pipe(Effect.catch(() => Effect.succeed(null))))
      if (!own) written = saved
      const machine = me.name
      const next = yield* reader.read(stamp).pipe(
        Effect.flatMap((reading) =>
          Effect.gen(function* () {
            if (reading.state === "unchanged") return { machine, state: "read" as const, paths: saved?.paths ?? [] }
            const paths = reading.state === "read" ? yield* toVaultPaths(reading.paths) : []
            stamp = reading.state === "read" ? reading.stamp : null
            return { machine, state: "read" as const, paths }
          }),
        ),
        Effect.tapError((error) => Effect.logWarning("rekordbox", error)),
        Effect.catch(() => Effect.succeed({ machine, state: "unreadable" as const, paths: saved?.paths ?? [] })),
      )
      if (!own || !Bun.deepEquals(own, next)) own = next
    })

    const share = Effect.fnUntraced(function* () {
      if (!own) return
      if (written && Bun.deepEquals(own, written) && (yield* fs.exists(join(dir, ownName)))) return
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
        if (known && known.info.size === info.size && known.info.mtimeMs === info.mtimeMs) continue
        const machine = yield* readStatus(name).pipe(
          Effect.map(toMachine),
          Effect.tapError((error) => Effect.logWarning(`rekordbox status ${name}`, error)),
          // Whatever it said last still counts.
          Effect.catch(() =>
            Effect.succeed({
              machine:
                known?.machine.machine ?? name.replace(/(-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})?\.yaml$/, ""),
              state: "unreadable" as const,
              keys: known?.machine.keys ?? new Set<string>(),
            }),
          ),
        )
        others.set(name, { info, machine })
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
        if (own && shownOwn?.status !== own) shownOwn = { status: own, machine: toMachine(own) }
        const machines = [shownOwn!.machine, ...[...others.values()].map(({ machine }) => machine)]
        if (!hadOthers) machines.push({ machine: "another Mac", state: "unreadable", keys: new Set() })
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
      useOf: (paths: readonly string[]) => Effect.map(SubscriptionRef.get(seen), (now) => useIn(now, paths)),
      changes: SubscriptionRef.changes(seen),
    }
  })

export type Rekordbox = Effect.Success<ReturnType<typeof openRekordbox>>
