import { Clock, Effect, Schema, Stream, SubscriptionRef } from "effect"
import { createHash, randomUUID } from "node:crypto"
import { dirname, extname, join } from "node:path"
import { Action, type HistoryEntry, TagEdits } from "@muse/contract"
import { parse, stringify } from "yaml"

import { FileIoFailed } from "./errors.ts"
import { formatFromPath } from "./audio.ts"
import { CatalogRecord } from "./catalog-record.ts"
import { MuseFs } from "./fs.ts"
import { IdentityEngine } from "./identity.ts"
import {
  readEdits,
  readSaid,
  readVersionLinks,
  setCatalogRecord,
  setEdits,
  setOwnCover,
  setVersionLink,
} from "./muse-system.ts"
import { fieldsOf, hasTags, pickTags } from "./origins.ts"
import type { Role } from "./role.ts"
import { trackTags } from "./tracks.ts"
import { fromVaultPath, type Vault, withoutRoot } from "./vault.ts"

/** How often a reader looks for what the Writer has done. */
const FOLLOW_MILLIS = 15_000

/** Older entries stay on disk but out of History. */
const KEPT_IN_HISTORY = 500

const ENTRY_FILE = /^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z-[0-9a-f]{8})\.yaml$/

/** Relative to the vault (ADR-0020). Journals sync between machines, so a path is checked before it is used. */
const VaultPath = Schema.String.check(
  Schema.makeFilter((path: string) => {
    const [room, ...rest] = path.split("/")
    return (
      ["Inbox", "Library", "Cold storage"].includes(room ?? "") &&
      rest.length > 0 &&
      rest.every((part) => part !== "" && part !== "." && part !== ".." && !part.includes("\0"))
    )
  }),
)

const Move = Schema.Struct({
  move: Schema.Struct({ from: VaultPath, to: VaultPath, identity: Schema.optionalKey(Schema.String) }),
})

/** A file sent to the OS Trash. Muse can't follow it there. */
const TrashMove = Schema.Struct({ trash: Schema.Struct({ path: VaultPath }) })

/** `after` is the new cover's SHA-256. The old cover's bytes are beside the entry, in `<id>.cover`. */
const CoverWrite = Schema.Struct({
  cover: Schema.Struct({
    path: VaultPath,
    identity: Schema.String,
    before: Schema.NullOr(Schema.Struct({ mime: Schema.String })),
    after: Schema.NullOr(Schema.String),
    /** Whether the cover was, and is, one the user chose. Left out when that doesn't change. */
    own: Schema.optionalKey(Schema.Struct({ before: Schema.Boolean, after: Schema.Boolean })),
  }),
})

/** What the user made of a Work's matches. Nothing in the file changes. */
const MatchWrite = Schema.Struct({
  match: Schema.Struct({
    path: VaultPath,
    identity: Schema.String,
    before: Schema.NullOr(CatalogRecord),
    after: Schema.NullOr(CatalogRecord),
  }),
})

/** The tags that change, and what that does to the Work's edits: a field missing on one side had, or has, none. */
const TagsWrite = Schema.Struct({
  tags: Schema.Struct({
    path: VaultPath,
    identity: Schema.String,
    before: TagEdits,
    after: TagEdits,
    edits: Schema.optionalKey(Schema.Struct({ before: TagEdits, after: TagEdits })),
  }),
})

const Link = Schema.NullOr(Schema.Literals(["linked", "separate"]))

/** What the user said of a Version link card: `identity` is a newer Version of `of`, or not. No file changes. */
const VersionWrite = Schema.Struct({
  version: Schema.Struct({ path: VaultPath, identity: Schema.String, of: Schema.String, before: Link, after: Link }),
})

/** A new AIFF with a WAV's samples and the track's tags and cover (#70). The WAV itself is untouched. */
const ConvertWrite = Schema.Struct({
  convert: Schema.Struct({ from: VaultPath, to: VaultPath, identity: Schema.String }),
})

/** A file Muse made, taken away again by an undo. Its audio is still in the file it was made from. */
const Unmade = Schema.Struct({ unmake: Schema.Struct({ path: VaultPath, identity: Schema.String }) })

const Entry = Schema.Struct({
  id: Schema.String,
  at: Schema.String,
  action: Schema.Union([Action, Schema.Literal("undo")]),
  /** The entry an undo reverses. */
  undoes: Schema.optionalKey(Schema.String),
  /** Shared by everything that was approved in one go. */
  batch: Schema.optionalKey(Schema.String),
  state: Schema.Literals(["started", "done", "failed"]),
  reason: Schema.optionalKey(Schema.String),
  /** In the order they run. Once done, only the ones that happened. */
  changes: Schema.NonEmptyArray(
    Schema.Union([Move, CoverWrite, TagsWrite, MatchWrite, TrashMove, VersionWrite, ConvertWrite, Unmade]),
  ),
})

export type JournalEntry = typeof Entry.Type
export type JournalChange = JournalEntry["changes"][number]
export type MoveChange = typeof Move.Type
export type CoverChange = typeof CoverWrite.Type
export type TagsChange = typeof TagsWrite.Type
export type MatchChange = typeof MatchWrite.Type
export type TrashChange = typeof TrashMove.Type
export type VersionChange = typeof VersionWrite.Type
export type ConvertChange = typeof ConvertWrite.Type
export type UnmadeChange = typeof Unmade.Type
export type Plan = Pick<JournalEntry, "action" | "undoes" | "batch" | "changes">

const decodeEntry = Schema.decodeUnknownEffect(Entry)

export const isMove = (change: JournalChange): change is MoveChange => "move" in change

export const isCover = (change: JournalChange): change is CoverChange => "cover" in change

export const isTags = (change: JournalChange): change is TagsChange => "tags" in change

export const isMatch = (change: JournalChange): change is MatchChange => "match" in change

export const isTrash = (change: JournalChange): change is TrashChange => "trash" in change

export const isVersion = (change: JournalChange): change is VersionChange => "version" in change

export const isConvert = (change: JournalChange): change is ConvertChange => "convert" in change

export const isUnmade = (change: JournalChange): change is UnmadeChange => "unmake" in change

/** Where the file was that a change is about, or was moved from. */
const pathOf = (change: JournalChange): string =>
  isMove(change)
    ? change.move.from
    : isCover(change)
      ? change.cover.path
      : isTags(change)
        ? change.tags.path
        : isMatch(change)
          ? change.match.path
          : isVersion(change)
            ? change.version.path
            : isConvert(change)
              ? change.convert.from
              : isUnmade(change)
                ? change.unmake.path
                : change.trash.path

/** The part of a record that the user decides. */
const decided = (record: CatalogRecord | null) =>
  record && [record.match?.id ?? null, record.declined, record.candidates.map(({ id }) => id)]

export const isSameDecision = (a: CatalogRecord | null, b: CatalogRecord | null): boolean =>
  Bun.deepEquals(decided(a), decided(b))

export const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex")

/** Where a file is written before it is swapped in. Recovery finds it by name. */
export const partialCopy = (id: string, path: string): string =>
  join(dirname(path), `.${id}.muse-partial${extname(path)}`)

/** Where the native module writes a conversion before it renames it into place. */
const nativePartial = (path: string): string => `${path}.muse-partial`

/**
 * One file per action in `.muse/journal`, written before anything else is touched. Opening it
 * settles every action that was cut off, so do that before anything reads the rooms. A reader
 * settles nothing, and follows what the Writer does.
 */
export const openJournal = (vault: Vault, role: Role) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    const dir = join(vault.museDir, "journal")
    /** Oldest first. */
    const entries = yield* SubscriptionRef.make<readonly JournalEntry[]>([])
    let lastTime = 0
    let loaded = ""

    const coverPath = (id: string) => join(dir, `${id}.cover`)

    const save = Effect.fnUntraced(function* (entry: JournalEntry) {
      yield* fs.writeAtomic(join(dir, `${entry.id}.yaml`), stringify(entry))
      yield* remember(entry)
    })

    const remember = (entry: JournalEntry) =>
      SubscriptionRef.update(entries, (all) =>
        [...all.filter(({ id }) => id !== entry.id), entry]
          .sort((a, b) => (a.id < b.id ? -1 : 1))
          .slice(-KEPT_IN_HISTORY),
      )

    /** Ids sort in the order things happened, even within a millisecond or after the clock goes back. */
    const newId = Effect.map(Clock.currentTimeMillis, (now) => {
      lastTime = Math.max(now, lastTime + 1)
      return `${new Date(lastTime).toISOString().replaceAll(":", "-")}-${randomUUID().slice(0, 8)}`
    })

    const done = (all: readonly JournalEntry[]) => all.filter((entry) => entry.state === "done")

    /** Where Muse has since put the file that was at `path` after the entry `id`. */
    const follow = (all: readonly JournalEntry[], id: string, path: string) =>
      done(all)
        .filter((entry) => entry.id > id)
        .flatMap(({ changes }) => changes.filter(isMove))
        .reduce((at, { move }) => (move.from === at ? move.to : at), path)

    const coverIs = (path: string, after: string | null) =>
      identity.readCover(path).pipe(
        Effect.map((cover) => (cover ? sha256(cover.bytes) : null) === after),
        Effect.catch(() => Effect.succeed(false)),
      )

    /** Null when the file can't be read. */
    const tagsAre = (path: string, after: TagEdits) =>
      fs.exists(path).pipe(
        Effect.flatMap((isThere) => (isThere ? identity.readTags(path) : Effect.succeed(null))),
        Effect.map((tags) => tags && hasTags(trackTags(tags), after)),
        Effect.catch(() => Effect.succeed(null)),
      )

    /** Records the user's edits as they are after a change, or as they were before it. */
    const keepEdits = ({ tags }: TagsChange, side: "before" | "after") =>
      tags.edits
        ? setEdits(
            vault.settings,
            tags.identity,
            fieldsOf({ ...tags.edits.before, ...tags.edits.after }),
            tags.edits[side],
          ).pipe(Effect.provideService(MuseFs, fs))
        : Effect.void

    /** Records whose cover it is after a change, or whose it was before it. */
    const keepOwnCover = ({ cover }: CoverChange, side: "before" | "after") =>
      cover.own
        ? setOwnCover(vault.settings, cover.identity, formatFromPath(cover.path), cover.own[side]).pipe(
            Effect.provideService(MuseFs, fs),
          )
        : Effect.void

    const keepMatch = ({ match }: MatchChange) =>
      setCatalogRecord(vault.settings, match.identity, "beatport", match.after).pipe(Effect.provideService(MuseFs, fs))

    const keepVersion = ({ version }: VersionChange) =>
      setVersionLink(vault.settings, version.identity, version.of, version.after).pipe(
        Effect.provideService(MuseFs, fs),
      )

    /** Whether the file at a path is one with this audio. False when there is none, or it can't be read. */
    const isAudioOf = (path: string, identityHint: string) =>
      fs.exists(path).pipe(
        Effect.flatMap((isThere) => (isThere ? identity.probe(path) : Effect.succeed(null))),
        Effect.map((probe) => probe !== null && probe.playable && probe.identityHint === identityHint),
        Effect.catch(() => Effect.succeed(false)),
      )

    /** Makes the edits agree with whether the tags were written. An edit made since is newer, so it stays. */
    const settleEdits = Effect.fnUntraced(function* (change: TagsChange, isWritten: boolean) {
      const { edits, identity } = change.tags
      if (!edits) return
      const fields = { ...edits.before, ...edits.after }
      const now = pickTags(yield* readEdits(vault.settings, identity).pipe(Effect.provideService(MuseFs, fs)), fields)
      const stale = pickTags(isWritten ? edits.before : edits.after, fields)
      if (Bun.deepEquals(now, stale)) yield* keepEdits(change, isWritten ? "after" : "before")
    })

    /** Whether one move of an action has been made. Finishes one that was cut off halfway. */
    const hasArrived = Effect.fnUntraced(function* (entry: JournalEntry, { move }: MoveChange) {
      const [from, to] = [fromVaultPath(vault, move.from), fromVaultPath(vault, move.to)]
      // A file that has to make way for this one may still be there, and look just like it.
      const inTheWay = entry.changes.filter(isMove).find((other) => other.move.from === move.to)
      if (inTheWay && (yield* fs.exists(from))) {
        const aside = fromVaultPath(vault, inTheWay.move.to)
        yield* Effect.ignore(fs.finishMove(to, aside))
        if (!(yield* fs.exists(aside))) return false
      }
      return yield* fs.finishMove(from, to).pipe(Effect.catch(() => fs.exists(to)))
    })

    /** Works out from the disk which changes of an action that didn't finish did happen. */
    const settle = Effect.fnUntraced(function* (entry: JournalEntry, why: string) {
      const reason = withoutRoot(vault, why)
      const happened: JournalChange[] = []
      // Changes run in order, so once a later one is found, the ones before it are known to be done.
      for (const change of entry.changes.toReversed()) {
        if (isMove(change)) {
          if ((yield* hasArrived(entry, change)) || happened.length > 0) happened.unshift(change)
          continue
        }
        if (isTrash(change)) {
          // Gone from where it was is all that can be known: the Trash is outside the vault.
          if (!(yield* fs.exists(fromVaultPath(vault, change.trash.path))) || happened.length > 0) {
            happened.unshift(change)
          }
          continue
        }
        if (isVersion(change)) {
          const now = yield* readVersionLinks(vault.settings, change.version.identity).pipe(
            Effect.map((links) => links[change.version.of] ?? null),
            Effect.provideService(MuseFs, fs),
            Effect.catch(() => Effect.succeed(change.version.before)),
          )
          if (happened.length > 0 || now === change.version.after) happened.unshift(change)
          continue
        }
        if (isConvert(change)) {
          const to = fromVaultPath(vault, change.convert.to)
          const partial = partialCopy(entry.id, to)
          yield* Effect.ignore(fs.remove(nativePartial(partial)))
          yield* Effect.ignore(fs.remove(partial))
          if (happened.length > 0 || (yield* isAudioOf(to, change.convert.identity))) happened.unshift(change)
          continue
        }
        if (isUnmade(change)) {
          if (happened.length > 0 || !(yield* fs.exists(fromVaultPath(vault, change.unmake.path)))) {
            happened.unshift(change)
          }
          continue
        }
        if (isMatch(change)) {
          const now = yield* readSaid(vault.settings, change.match.identity).pipe(
            Effect.map(({ beatport }) => beatport),
            Effect.provideService(MuseFs, fs),
            Effect.catch(() => Effect.succeed(change.match.before)),
          )
          if (isSameDecision(now, change.match.after)) happened.unshift(change)
          continue
        }
        const at = pathOf(change)
        const path = fromVaultPath(vault, follow(yield* SubscriptionRef.get(entries), entry.id, at))
        const look = isCover(change) ? coverIs(path, change.cover.after) : tagsAre(path, change.tags.after)
        const found = happened.length > 0 || (yield* look)
        const hasHappened = found === true
        if (hasHappened) happened.unshift(change)
        // Without the file there is no telling, and an edit is not lost over that.
        if (isTags(change) && found !== null) {
          yield* settleEdits(change, hasHappened).pipe(
            Effect.catch((error) => Effect.logWarning(`Edits of ${change.tags.path}`, error)),
          )
        }
        if (isCover(change) && (hasHappened || (yield* fs.exists(path)))) {
          yield* keepOwnCover(change, hasHappened ? "after" : "before").pipe(
            Effect.catch((error) => Effect.logWarning(`Cover of ${change.cover.path}`, error)),
          )
        }
        // Only ever a copy: the original is known to be at one of its two places.
        if (happened.length > 0 || (yield* fs.exists(path))) {
          yield* Effect.ignore(fs.remove(partialCopy(entry.id, fromVaultPath(vault, at))))
        }
      }
      const finished = happened.length === entry.changes.length
      // A Keeper must not stay in Cold storage when what replaces it never arrived. An AIFF made from a WAV that is
      // still in the Inbox goes again: its samples are the WAV's.
      // Once an undo has taken an AIFF away, going back would leave the Work in no room: what it did stays, and the
      // WAV it came back with stays in the Inbox.
      const undoable = (change: JournalChange) => isMove(change) || isConvert(change)
      const isPastReturn = happened.some(isUnmade)
      for (const change of finished || isPastReturn ? [] : happened.filter(undoable).toReversed()) {
        const isBack = isMove(change)
          ? yield* fs.move(fromVaultPath(vault, change.move.to), fromVaultPath(vault, change.move.from)).pipe(
              Effect.as(true),
              Effect.catch(() => Effect.succeed(false)),
            )
          : yield* Effect.gen(function* () {
              const { from, to, identity: made } = (change as ConvertChange).convert
              if (!(yield* isAudioOf(fromVaultPath(vault, from), made))) return false
              if (!(yield* isAudioOf(fromVaultPath(vault, to), made))) return false
              return yield* fs.remove(fromVaultPath(vault, to)).pipe(
                Effect.as(true),
                Effect.catch(() => Effect.succeed(false)),
              )
            })
        if (!isBack) break
        happened.splice(happened.indexOf(change), 1)
      }
      const [first, ...rest] = happened
      const { reason: _, ...planned } = entry
      if (!first || (entry.action === "undo" && !finished)) return { ...planned, state: "failed" as const, reason }
      return {
        ...planned,
        // An approval that only got as far as the cover or the tags.
        action:
          entry.action === "undo" || happened.some(isMove) || happened.some(isVersion)
            ? entry.action
            : happened.some(isCover)
              ? ("set cover" as const)
              : happened.some(isTags)
                ? ("edit" as const)
                : entry.action,
        state: "done" as const,
        changes: [first, ...rest] as const,
      }
    })

    const listIds = Effect.gen(function* () {
      if (!(yield* fs.exists(dir))) return []
      return (yield* fs.readDir(dir))
        .flatMap((name) => ENTRY_FILE.exec(name)?.[1] ?? [])
        .sort()
        .slice(-KEPT_IN_HISTORY)
    })

    const load = Effect.gen(function* () {
      const ids = yield* listIds
      loaded = ids.join()
      const read = yield* Effect.forEach(
        ids,
        (id) =>
          fs.readText(join(dir, `${id}.yaml`)).pipe(
            Effect.flatMap((text) =>
              Effect.try({
                try: () => parse(text) as unknown,
                catch: (cause) => new FileIoFailed({ op: "parse", path: id, cause: String(cause) }),
              }),
            ),
            Effect.flatMap(decodeEntry),
            Effect.filterOrFail((entry) => entry.id === id),
            Effect.tapError((error) => Effect.logWarning(`Journal entry ${id}`, error)),
            Effect.catch(() => Effect.succeed(null)),
          ),
        { concurrency: 16 },
      )
      const known = read.filter((entry) => entry !== null)
      yield* SubscriptionRef.set(entries, known)
      const newest = /^(.{10}T)(\d\d)-(\d\d)-(.{7})/.exec(ids.at(-1) ?? "")
      if (newest) lastTime = Date.parse(`${newest[1]}${newest[2]}:${newest[3]}:${newest[4]}`)
      for (const entry of known) {
        if (role === "reader" || entry.state !== "started") continue
        yield* settle(entry, "Muse quit before this finished.").pipe(
          Effect.flatMap((settled) => save(settled).pipe(Effect.catch(() => remember(settled)))),
        )
      }
    }).pipe(Effect.catch((error) => Effect.logWarning("Journal", error)))
    yield* load

    if (role === "reader") {
      yield* Effect.sleep(FOLLOW_MILLIS).pipe(
        Effect.andThen(
          Effect.gen(function* () {
            const ids = yield* listIds.pipe(Effect.catch(() => Effect.succeed([])))
            const all = yield* SubscriptionRef.get(entries)
            const isOld = all.some(({ state }) => state === "started") || ids.join() !== loaded
            if (isOld) yield* load
          }),
        ),
        Effect.forever,
        Effect.forkScoped,
      )
    }

    const isUndone = (all: readonly JournalEntry[], id: string) =>
      all.some((entry) => entry.state === "done" && entry.undoes === id)

    const isUndoable = (all: readonly JournalEntry[], entry: JournalEntry) =>
      entry.state === "done" &&
      entry.action !== "undo" &&
      // Finder's Put Back undoes it.
      !entry.changes.some(isTrash) &&
      !isUndone(all, entry.id) &&
      // A file that has moved on is put back by undoing that move first. Tags count too: a Processed
      // track's name and Required fields came from them.
      entry.changes.filter(isMove).every(({ move }) => follow(all, entry.id, move.to) === move.to) &&
      entry.changes.filter(isConvert).every(({ convert }) => follow(all, entry.id, convert.to) === convert.to) &&
      (entry.changes.some(isMove) ||
        entry.changes
          .filter((change) => isTags(change) || isMatch(change) || isVersion(change))
          .every((change) => follow(all, entry.id, pathOf(change)) === pathOf(change)))

    const toHistory = (all: readonly JournalEntry[], entry: JournalEntry): readonly HistoryEntry[] => {
      if (entry.action === "undo" || entry.state === "started") return []
      // The last move is the track's own. Any before it made way for it. A WAV's own is to the AIFF made of it; its
      // move to Cold storage comes after.
      const made = entry.changes.find(isConvert)?.convert
      const moves = entry.changes.filter(isMove)
      const own = made ?? moves.at(-1)?.move
      const others = made ? moves.filter(({ move }) => move.from !== made.from) : moves.slice(0, -1)
      const path = entry.changes.filter((change) => !isMove(change)).map(pathOf)[0] ?? ""
      return [
        {
          id: entry.id,
          at: entry.at,
          action: entry.action,
          from: own?.from ?? path,
          to: own?.to ?? path,
          replaced: others[0]?.move.from ?? null,
          state: entry.state === "failed" ? "failed" : isUndone(all, entry.id) ? "undone" : "done",
          reason: entry.reason ?? null,
          undoable: isUndoable(all, entry),
        },
      ]
    }

    return {
      newId,
      /** Keeps the old cover beside the entry that replaces it. */
      keepCover: (id: string, bytes: Uint8Array) => fs.writeAtomic(coverPath(id), bytes),
      keepEdits,
      keepOwnCover,
      keepMatch,
      keepVersion,
      keptCover: (id: string) => fs.readBytes(coverPath(id)),

      /** Records the plan, runs it, then records how it ended. */
      during: <A, E extends { readonly reason: string }, R>(id: string, plan: Plan, run: Effect.Effect<A, E, R>) =>
        Effect.gen(function* () {
          const at = new Date(yield* Clock.currentTimeMillis).toISOString()
          const entry: JournalEntry = { id, at, ...plan, state: "started" }
          yield* save(entry)
          /** The change itself is over. An entry left at `started` on disk is settled by the next launch. */
          const end = (ended: JournalEntry) =>
            save(ended).pipe(
              Effect.tapError((error) => Effect.logWarning("Journal", error)),
              Effect.catch(() => remember(ended)),
            )
          const result = yield* run.pipe(Effect.tapError(({ reason }) => Effect.flatMap(settle(entry, reason), end)))
          yield* end({ ...entry, state: "done" })
          return result
        }),

      /** What to undo, newest first: the entry or batch asked for, or whatever was done last. */
      toUndo: (wanted: string | null) =>
        Effect.map(SubscriptionRef.get(entries), (all): readonly string[] => {
          const undoable = all.filter((entry) => isUndoable(all, entry)).toReversed()
          const first = undoable.find(({ id, batch }) => wanted === null || id === wanted || batch === wanted)
          if (!first) return []
          return first.batch === undefined || first.id === wanted
            ? [first.id]
            : undoable.filter(({ batch }) => batch === first.batch).map(({ id }) => id)
        }),

      /** An entry that can be undone. */
      undoable: (id: string) =>
        Effect.map(SubscriptionRef.get(entries), (all) => {
          const entry = all.find((entry) => entry.id === id && isUndoable(all, entry))
          if (!entry) return null
          return {
            entry,
            batch: entry.batch ?? null,
            shown: toHistory(all, entry)[0]!,
            now: (path: string) => follow(all, entry.id, path),
          }
        }),

      /** Newest first. */
      history: Stream.map(SubscriptionRef.changes(entries), (all) =>
        all.toReversed().flatMap((entry) => toHistory(all, entry)),
      ),
    }
  })

export type Journal = Effect.Success<ReturnType<typeof openJournal>>
