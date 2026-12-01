import { Effect, Semaphore } from "effect"
import { basename, dirname, extname, join, sep } from "node:path"
import {
  ChangeFailed,
  type ColdReason,
  CoverRejected,
  type InboxKeeper,
  type InboxTrack,
  MAX_COVER_BYTES,
  NameTaken,
  NotReady,
  NotWriter,
  type RekordboxUse,
  type SwapChoice,
} from "@muse/contract"

import { isAudioFile } from "./audio.ts"
import { normaliseCover, thumbnail } from "./cover.ts"
import { MuseFs } from "./fs.ts"
import { IdentityEngine } from "./identity.ts"
import type { Inbox } from "./inbox.ts"
import { isIgnoredPath } from "./inbox-files.ts"
import { type CoverChange, isCover, isMove, type Journal, type JournalChange, partialCopy, sha256 } from "./journal.ts"
import { readLeaveAlone, readSources, setLeaveAlone } from "./muse-system.ts"
import type { Rekordbox } from "./rekordbox.ts"
import type { Stored } from "./stored.ts"
import type { CachedRead } from "./track-cache.ts"
import type { Tracks } from "./tracks.ts"
import { fromVaultPath, toVaultPath, type Vault } from "./vault.ts"
import { bestOf, formatRank, type Works } from "./works.ts"

const THUMBNAIL_SIDE = 96

/** Cold storage's folders say why a file is there (ADR-0005). */
export const COLD_FOLDERS: Record<ColdReason, string> = { duplicate: "Duplicates", replaced: "Replaced" }

/** An Inbox track, with the read it is based on. */
type Found = { readonly track: InboxTrack; readonly read: CachedRead }

/** Null takes the cover out. */
type NewCover = { readonly mime: string; readonly bytes: Uint8Array } | null

/** Where an action left the file that one of its changes was made to. */
const whereAfter = (changes: readonly JournalChange[], change: CoverChange): string =>
  changes
    .slice(changes.indexOf(change))
    .filter(isMove)
    .reduce((at, { move }) => (move.from === at ? move.to : at), change.cover.path)

/** Everything that changes a track's file or place. One change at a time, and never cut off halfway. */
export const openProcessing = (
  vault: Vault,
  tracks: Tracks,
  stored: Stored,
  inbox: Inbox,
  works: Works,
  journal: Journal,
  rekordbox: Rekordbox,
  /** Asked before each change. */
  mayChange: Effect.Effect<void, NotWriter>,
) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    const changing = yield* Semaphore.make(1)
    let isClosed = false

    /** A page reload interrupts its requests. A change that has begun still finishes. */
    const asOneChange = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      changing.withPermits(1)(
        Effect.uninterruptible(
          Effect.gen(function* () {
            if (isClosed) return yield* new NotWriter()
            yield* mayChange
            return yield* effect
          }),
        ),
      )

    // Waits for a change that has begun, so the lock is never let go of, or the Journal read again, during one.
    yield* Effect.addFinalizer(() => changing.withPermits(1)(Effect.sync(() => (isClosed = true))))

    const failed = (path: string) =>
      Effect.mapError((error: { readonly cause: string }) => new ChangeFailed({ path, reason: error.cause }))

    /** The track and the read it is based on, if the file is still the one the UI is showing. */
    const current = Effect.fnUntraced(function* (path: string) {
      const found = yield* inbox.find(path)
      if (!found) return yield* new NotReady({ path, reason: "That track isn’t in the Inbox any more." })
      if (found.track.state === "reading" || !(yield* tracks.isCurrent(found.read))) {
        yield* inbox.look(path)
        return yield* new NotReady({ path, reason: "The file just changed. Muse is reading it again." })
      }
      return found
    })

    /**
     * Writes a cover into a copy, or takes it out, checks the copy still holds the same audio, then swaps it in.
     * The original is untouched until the copy is known to be good.
     */
    const writeCover = Effect.fnUntraced(function* (id: string, read: CachedRead, cover: NewCover) {
      const path = fromVaultPath(vault, read.path)
      const copy = partialCopy(id, path)
      return yield* Effect.gen(function* () {
        yield* fs.copyFile(path, copy).pipe(failed(read.path))
        yield* (cover ? identity.writeCover(copy, cover.mime, cover.bytes) : identity.removeCover(copy)).pipe(
          failed(read.path),
        )
        const info = yield* fs.stat(copy).pipe(failed(read.path))
        const after = yield* tracks.decode(copy, info)
        if (!after.playable || after.identity !== read.identity) {
          return yield* new ChangeFailed({ path: read.path, reason: "Writing the cover would have changed the audio." })
        }
        if (!(yield* tracks.isCurrent(read))) {
          return yield* new ChangeFailed({ path: read.path, reason: "The file changed in the meantime." })
        }
        yield* fs.replace(copy, path).pipe(failed(read.path))
        return { ...after, path: read.path }
      }).pipe(Effect.onError(() => Effect.ignore(fs.remove(copy))))
    })

    const coverOf = (path: string) => identity.readCover(fromVaultPath(vault, path))

    /** The journal's record of a cover about to be replaced, with the old one kept. */
    const coverChange = (id: string, read: CachedRead, after: Uint8Array | null) =>
      Effect.gen(function* () {
        const before = yield* coverOf(read.path)
        if (before) yield* journal.keepCover(id, before.bytes)
        const change: CoverChange = {
          cover: {
            path: read.path,
            identity: read.identity,
            before: before && { mime: before.mime },
            after: after && sha256(after),
          },
        }
        return change
      }).pipe(failed(read.path))

    /** Runs a journaled plan. A journal that can't be written stops the change before it starts. */
    const journaled = <A, E extends { readonly reason: string }>(
      path: string,
      id: string,
      plan: Parameters<typeof journal.during>[1],
      run: Effect.Effect<A, E>,
    ) =>
      journal
        .during(id, plan, run)
        .pipe(Effect.mapError((error) => ("reason" in error ? error : new ChangeFailed({ path, reason: error.cause }))))

    const moveTrack = Effect.fnUntraced(function* (read: CachedRead, to: string) {
      yield* fs.move(fromVaultPath(vault, read.path), fromVaultPath(vault, to)).pipe(failed(read.path))
      yield* inbox.moved(read.path, { ...read, path: to })
    })

    /** Moves several files, or none of them. */
    const moveAll = Effect.fnUntraced(function* (moves: readonly { read: CachedRead; to: string }[]) {
      const made: (typeof moves)[number][] = []
      yield* Effect.forEach(moves, (move) =>
        Effect.tap(moveTrack(move.read, move.to), () => Effect.sync(() => made.unshift(move))),
      ).pipe(
        Effect.tapError(() =>
          Effect.forEach(made, ({ read, to }) => Effect.ignore(moveTrack({ ...read, path: to }, read.path))),
        ),
      )
    })

    /** The Library's files of this Work, known to be what they were when they were compared. */
    const keepersOf = Effect.fnUntraced(function* (read: CachedRead) {
      const left = stored.libraryLeft()
      if (left !== 0) {
        const count = left === null ? "" : ` ${left} ${left === 1 ? "file" : "files"} to go.`
        return yield* new NotReady({
          path: read.path,
          reason: `Muse is still reading the Library to check for duplicates.${count}`,
        })
      }
      const copies = yield* works.inLibrary()(read)
      for (const copy of copies) {
        if (!(yield* tracks.isCurrent(copy))) {
          return yield* new NotReady({
            path: read.path,
            reason: `${copy.path} just changed. Muse is reading it again.`,
          })
        }
      }
      return copies
    })

    const isLeftAlone = ({ path, identity }: CachedRead) =>
      readLeaveAlone(vault.settings, identity).pipe(
        Effect.map((paths) => paths.includes(path)),
        Effect.provideService(MuseFs, fs),
        failed(path),
      )

    /** Recorded before the file is there, so nothing can move it in between. */
    const leaveAlone = (read: CachedRead, path: string) =>
      read.identity && path.startsWith(`${basename(vault.inbox)}/`)
        ? setLeaveAlone(vault.settings, read.identity, path, true).pipe(Effect.provideService(MuseFs, fs), failed(path))
        : Effect.void

    /** The file has left that place, so whatever comes there next is new. */
    const noLongerLeftAlone = ({ path, identity }: CachedRead) =>
      identity
        ? setLeaveAlone(vault.settings, identity, path, false).pipe(Effect.provideService(MuseFs, fs), Effect.ignore)
        : Effect.void

    const coldPlace = (reason: ColdReason, path: string, taken: readonly string[] = []) =>
      Effect.map(freeName(join(vault.coldStorage, COLD_FOLDERS[reason]), basename(path), taken), (target) =>
        toVaultPath(vault, target),
      )

    /** Renames and moves a Ready track into the Library. What it replaces goes to Cold storage. */
    const admit = Effect.fnUntraced(function* (
      { track, read }: Found,
      copies: readonly CachedRead[],
      action: "approve" | "replace",
    ) {
      const { path } = track
      if (track.lane !== "ready" || !track.targetName) {
        return yield* new NotReady({ path, reason: notReadyReason(track) })
      }
      const target = join(vault.library, track.targetName)
      const to = toVaultPath(vault, target)
      const makesWay = copies.some((copy) => copy.path === to)
      if (!makesWay && (yield* fs.exists(target))) return yield* new NameTaken({ path, taken: to })

      const cover = yield* coverOf(path).pipe(failed(path))
      const jpeg = cover
        ? yield* normaliseCover(cover.bytes).pipe(
            Effect.mapError((problem) => new NotReady({ path, reason: `The cover is ${problem}.` })),
          )
        : null

      const out: { read: CachedRead; to: string }[] = []
      for (const copy of copies) {
        const taken = out.map((move) => fromVaultPath(vault, move.to))
        out.push({ read: copy, to: yield* coldPlace("replaced", copy.path, taken) })
      }

      const id = yield* journal.newId
      const moves = [
        ...out.map(({ read, to }) => ({ move: { from: read.path, to, identity: read.identity } })),
        { move: { from: path, to, identity: read.identity } },
      ] as const
      const [first, ...rest]: readonly JournalChange[] = jpeg ? [yield* coverChange(id, read, jpeg), ...moves] : moves

      return yield* journaled(
        path,
        id,
        { action, changes: [first!, ...rest] },
        Effect.gen(function* () {
          const ready = jpeg ? yield* writeCover(id, read, { mime: "image/jpeg", bytes: jpeg }) : read
          yield* moveAll([...out, { read: ready, to }]).pipe(
            // The new cover stays; show the file as it now is.
            Effect.tapError(() => inbox.accept(ready)),
          )
          yield* noLongerLeftAlone(read)
          return { path: to, entry: id }
        }),
      )
    })

    const useOf = (copies: readonly CachedRead[]) => rekordbox.useOf(copies.map(tracks.placeOf))

    /** A Work's Keeper as its card shows it, from all of its Library files. */
    const keeperOf = Effect.fnUntraced(function* (copies: readonly CachedRead[]) {
      const best = bestOf(copies)
      if (!best) return null
      const keeper: InboxKeeper = {
        path: best.path,
        format: best.format,
        files: copies.map(({ path }) => path).sort(),
        rekordbox: yield* useOf([...copies].sort((a, b) => (a.path < b.path ? -1 : 1))),
      }
      return keeper
    })

    /** Whether rekordbox has none of these, on any Mac, right now. */
    const isClear = Effect.fnUntraced(function* (copies: readonly CachedRead[]) {
      if ((yield* useOf(copies)).state !== "clear") return false
      yield* rekordbox.check
      return (yield* useOf(copies)).state === "clear"
    })

    const approve = (path: string) =>
      asOneChange(
        Effect.gen(function* () {
          const found = yield* current(path)
          const copies = yield* keepersOf(found.read)
          if (copies.length > 0 && !(yield* isClear(copies))) {
            const use = yield* useOf(copies)
            return yield* new NotReady({ path, reason: askFirst(use) })
          }
          return yield* admit(found, copies, "approve")
        }),
      )

    /** The user's answer to a swap that Muse won't make on its own. */
    const resolveCard = (path: string, choice: SwapChoice, shown: InboxKeeper) =>
      asOneChange(
        Effect.gen(function* () {
          const found = yield* current(path)
          const copies = yield* keepersOf(found.read)
          if (copies.length === 0) {
            return yield* new NotReady({ path, reason: "The Library doesn’t have this track any more." })
          }
          if (choice === "swap") {
            yield* rekordbox.check
            const keeper = yield* keeperOf(copies)
            if (!Bun.deepEquals(keeper, shown)) {
              return yield* new NotReady({
                path,
                reason: "The Keeper changed since you saw the card. Look at it again.",
              })
            }
            return yield* admit(found, copies, "approve")
          }
          const id = yield* journal.newId
          const to = yield* toDuplicates(found.read, id, "keep")
          yield* noLongerLeftAlone(found.read)
          return { path: to, entry: id }
        }),
      )

    const toDuplicates = Effect.fnUntraced(function* (read: CachedRead, id: string, action: "duplicate" | "keep") {
      const to = yield* coldPlace("duplicate", read.path)
      const plan = { action, changes: [{ move: { from: read.path, to, identity: read.identity } }] } as const
      yield* journaled(read.path, id, plan, moveTrack(read, to))
      return to
    })

    /** Whether another Inbox file of the same Work and format is the one to keep. */
    const hasBetterTwin = Effect.fnUntraced(function* (mine: Found) {
      for (const twin of yield* works.inInbox()(mine.read)) {
        const other = yield* inbox.find(twin.path)
        if (!other || other.track.state !== "read" || twin.format !== mine.read.format) continue
        if (!(yield* tracks.isCurrent(twin))) continue
        if (yield* isLeftAlone(twin)) return true
        const order =
          other.track.missing.length - mine.track.missing.length ||
          twin.mtimeMs - mine.read.mtimeMs ||
          (twin.path < mine.read.path ? -1 : 1)
        if (order < 0) return true
      }
      return false
    })

    /** Makes the move an arrival calls for, if any, without anyone asking (#61). */
    const resolve = (path: string) =>
      asOneChange(
        Effect.gen(function* () {
          const found = yield* current(path)
          const { track, read } = found
          if (track.state !== "read" || (yield* isLeftAlone(read))) return
          const copies = yield* keepersOf(read)
          const keeper = bestOf(copies)
          const isBetter = !keeper || formatRank(read.format) > formatRank(keeper.format)
          if (keeper && isBetter && (yield* isClear(copies))) {
            return yield* Effect.asVoid(admit(found, copies, "replace"))
          }
          if (isBetter && !(yield* hasBetterTwin(found))) return
          yield* toDuplicates(read, yield* journal.newId, "duplicate")
        }),
      )

    /** Moves a file out of another room, into its Source's Inbox folder. */
    const toInbox = (path: string, room: string, action: "unprocess" | "restore") =>
      asOneChange(
        Effect.gen(function* () {
          const notThere = new NotReady({ path, reason: `That track isn’t in ${roomName(basename(room))}.` })
          const [first, ...rest] = path.split("/")
          if (first !== basename(room) || rest.length === 0 || isIgnoredPath(rest)) return yield* notThere
          if (!isAudioFile(path)) return yield* notThere
          const info = yield* fs.stat(fromVaultPath(vault, path)).pipe(Effect.mapError(() => notThere))
          if (info.isDirectory) return yield* notThere

          const read = yield* tracks.readAt(path, info)
          const recorded = read.identity
            ? yield* readSources(vault.settings, read.identity).pipe(
                Effect.provideService(MuseFs, fs),
                Effect.catch(() => Effect.succeed<Record<string, never>>({})),
              )
            : {}
          const folder = join(vault.inbox, recorded[read.format] ?? "Other")
          const target = yield* freeName(folder, basename(path))
          const to = toVaultPath(vault, target)

          const id = yield* journal.newId
          return yield* journaled(
            path,
            id,
            { action, changes: [{ move: { from: path, to, identity: read.identity } }] },
            leaveAlone(read, to).pipe(Effect.andThen(moveTrack(read, to)), Effect.as({ path: to, entry: id })),
          )
        }),
      )

    const unprocess = (path: string) => toInbox(path, vault.library, "unprocess")

    const restore = (path: string) => toInbox(path, vault.coldStorage, "restore")

    /** The Inbox and Cold storage take any name, so a clash only needs a number. */
    const freeName = Effect.fnUntraced(function* (folder: string, name: string, taken: readonly string[] = []) {
      const ext = extname(name)
      const stem = basename(name, ext)
      let target = join(folder, name)
      for (let n = 2; taken.includes(target) || (yield* fs.exists(target)); n++) {
        target = join(folder, `${stem} (${n})${ext}`)
      }
      return target
    })

    const setCover = (path: string, image: Uint8Array) =>
      asOneChange(
        Effect.gen(function* () {
          if (image.byteLength > MAX_COVER_BYTES) return yield* new CoverRejected({ path, reason: "too large" })
          const { track, read } = yield* current(path)
          if (track.state === "unplayable") return yield* new NotReady({ path, reason: "Muse can’t read that file." })
          const jpeg = yield* normaliseCover(image).pipe(
            Effect.mapError((reason) => new CoverRejected({ path, reason })),
          )
          const id = yield* journal.newId
          const cover = { mime: "image/jpeg", bytes: jpeg ?? image }
          yield* journaled(
            path,
            id,
            { action: "set cover", changes: [yield* coverChange(id, read, cover.bytes)] },
            Effect.flatMap(writeCover(id, read, cover), inbox.accept),
          )
        }),
      )

    /** The file an action left at `path`, if it is still there and still the same audio. */
    const left = Effect.fnUntraced(function* (path: string, identity: string | undefined) {
      const gone = new NotReady({ path, reason: `${basename(path)} isn’t where Muse put it any more.` })
      const info = yield* fs.stat(fromVaultPath(vault, path)).pipe(Effect.mapError(() => gone))
      const read = yield* tracks.readAt(path, info)
      if (identity !== undefined && read.identity !== identity) {
        return yield* new NotReady({ path, reason: `${basename(path)} is a different recording now.` })
      }
      return read
    })

    /** What puts a replaced cover back. It may be back already, after an undo that was cut off. */
    const coverUndo = Effect.fnUntraced(function* (id: string, undoes: string, { cover }: CoverChange, path: string) {
      const read = yield* left(path, cover.identity)
      const old: NewCover = cover.before && {
        mime: cover.before.mime,
        bytes: yield* journal
          .keptCover(undoes)
          .pipe(Effect.mapError(() => new NotReady({ path, reason: "The old cover isn’t in the Journal any more." }))),
      }
      const now = yield* coverOf(path).pipe(
        Effect.map((cover) => cover && sha256(cover.bytes)),
        failed(path),
      )
      const isBack = now === (old && sha256(old.bytes))
      if (!isBack && now !== cover.after) {
        return yield* new NotReady({ path, reason: `${basename(path)} has a different cover now.` })
      }
      return { read, old, isBack, change: yield* coverChange(id, read, old && old.bytes) }
    })

    /** Covers go back first, so an undo cut off before the file moves can simply be tried again. */
    const undo = (wanted: string | null) =>
      asOneChange(
        Effect.gen(function* () {
          const found = yield* journal.toUndo(wanted)
          if (!found) {
            const reason = wanted === null ? "Nothing to undo." : "That can’t be undone any more."
            return yield* new NotReady({ path: "", reason })
          }
          const { entry, shown, now } = found
          // ⌘Z names no file, so it must not take one from rekordbox by surprise. A Mac that only hasn't
          // checked in doesn't count, or ⌘Z would fail after every approval while that Mac is off.
          const leaving = entry.changes
            .filter(isMove)
            .map(({ move }) => move.to)
            .filter((to) => to.startsWith(`${basename(vault.library)}/`))
          if (wanted === null && leaving.length > 0) {
            yield* rekordbox.check
            const use = yield* rekordbox.useOf(leaving.map((path) => ({ path, since: 0 })))
            if (use.state === "imported" || use.unreadable.length > 0) {
              return yield* new NotReady({
                path: shown.to,
                reason: `${askFirst(use)} Undo it in History if you’re sure.`,
              })
            }
          }
          const id = yield* journal.newId

          const covers = yield* Effect.forEach(entry.changes.filter(isCover), (change) =>
            coverUndo(id, entry.id, change, now(whereAfter(entry.changes, change))),
          )

          const made = entry.changes.filter(isMove).toReversed()
          const moves = yield* Effect.forEach(made, ({ move }) =>
            Effect.gen(function* () {
              const read = yield* left(move.to, move.identity)
              const { identity } = read
              let to = move.from
              if (to.startsWith(`${basename(vault.library)}/`)) {
                const others = (yield* works.inLibrary()(read)).filter(({ path }) =>
                  made.every((other) => other.move.to !== path),
                )
                if (others[0]) {
                  return yield* new NotReady({
                    path: move.to,
                    reason: `The Library has this track as ${others[0].path}.`,
                  })
                }
              }
              const makesWay = made.some((other) => other.move.to === to)
              if (!makesWay && (yield* fs.exists(fromVaultPath(vault, to)))) {
                const target = fromVaultPath(vault, to)
                if (!target.startsWith(vault.inbox + sep)) return yield* new NameTaken({ path: move.to, taken: to })
                to = toVaultPath(vault, yield* freeName(dirname(target), basename(target)))
              }
              return { move: { from: move.to, to, identity } }
            }),
          )

          const [first, ...rest] = [...covers.map(({ change }) => change), ...moves]
          if (!first) return yield* new NotReady({ path: shown.to, reason: "Nothing to undo." })
          yield* journaled(
            shown.to,
            id,
            { action: "undo", undoes: entry.id, changes: [first, ...rest] },
            Effect.gen(function* () {
              for (const { read, old, isBack } of covers) {
                if (!isBack) yield* inbox.accept(yield* writeCover(id, read, old))
              }
              const ready = yield* Effect.forEach(moves, ({ move }) =>
                Effect.map(left(move.from, move.identity), (read) => ({ read, to: move.to })),
              )
              for (const { read, to } of ready) yield* leaveAlone(read, to)
              yield* moveAll(ready)
              for (const { read } of ready) yield* noLongerLeftAlone(read)
            }),
          )
          return { ...shown, state: "undone" as const, undoable: false }
        }),
      )

    const getCover = Effect.fnUntraced(
      function* (path: string, size: "small" | "full") {
        if (!(yield* inbox.find(path))) return null
        const cover = yield* coverOf(path)
        if (!cover) return null
        // Always sent as JPEG, so a picture's claimed type never reaches the page.
        return { mime: "image/jpeg", bytes: yield* thumbnail(cover.bytes, size === "small" ? THUMBNAIL_SIDE : 640) }
      },
      Effect.catch(() => Effect.succeed(null)),
    )

    return { keeperOf, approve, resolveCard, unprocess, restore, resolve, setCover, undo, getCover }
  })

export type Processing = Effect.Success<ReturnType<typeof openProcessing>>

const roomName = (folder: string): string => (folder === "Library" ? "the Library" : folder)

const askFirst = (use: RekordboxUse): string => {
  if (use.state === "imported") return `rekordbox has this track on ${new Intl.ListFormat("en").format(use.machines)}.`
  return use.state === "unknown"
    ? "Muse can’t tell whether rekordbox has this track."
    : "Muse is still checking whether rekordbox has this track."
}

const notReadyReason = (track: InboxTrack): string =>
  track.state === "unplayable"
    ? "Muse can’t play that file."
    : `Still needs ${track.missing.map(({ field, reason }) => (reason === "missing" ? field : `a better ${field}`)).join(", ")}.`
