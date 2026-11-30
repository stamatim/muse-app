import { Effect, Semaphore } from "effect"
import { basename, dirname, extname, join, sep } from "node:path"
import {
  ChangeFailed,
  CoverRejected,
  type InboxTrack,
  MAX_COVER_BYTES,
  NameTaken,
  NotReady,
  NotWriter,
} from "@muse/contract"

import { isAudioFile } from "./audio.ts"
import { normaliseCover, thumbnail } from "./cover.ts"
import { MuseFs } from "./fs.ts"
import { IdentityEngine } from "./identity.ts"
import type { Inbox } from "./inbox.ts"
import { isIgnoredPath } from "./inbox-files.ts"
import { type CoverChange, isCover, isMove, type Journal, type JournalChange, partialCopy, sha256 } from "./journal.ts"
import { readSources } from "./muse-system.ts"
import type { CachedRead } from "./track-cache.ts"
import { fromVaultPath, toVaultPath, type Vault } from "./vault.ts"

const THUMBNAIL_SIDE = 96

type Changes = readonly [JournalChange, ...JournalChange[]]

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
  inbox: Inbox,
  journal: Journal,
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
      if (found.track.state === "reading" || !(yield* inbox.isCurrent(found.read))) {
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
        const after = yield* inbox.decode(copy, info)
        if (!after.playable || after.identity !== read.identity) {
          return yield* new ChangeFailed({ path: read.path, reason: "Writing the cover would have changed the audio." })
        }
        if (!(yield* inbox.isCurrent(read))) {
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

    const approve = (path: string) =>
      asOneChange(
        Effect.gen(function* () {
          const { track, read } = yield* current(path)
          if (track.lane !== "ready" || !track.targetName) {
            return yield* new NotReady({ path, reason: notReadyReason(track) })
          }
          const target = join(vault.library, track.targetName)
          const to = toVaultPath(vault, target)
          if (yield* fs.exists(target)) return yield* new NameTaken({ path, taken: to })

          const cover = yield* coverOf(path).pipe(failed(path))
          const jpeg = cover
            ? yield* normaliseCover(cover.bytes).pipe(
                Effect.mapError((problem) => new NotReady({ path, reason: `The cover is ${problem}.` })),
              )
            : null

          const id = yield* journal.newId
          const move = { move: { from: path, to, identity: read.identity } }
          const changes: Changes = jpeg ? [yield* coverChange(id, read, jpeg), move] : [move]

          return yield* journaled(
            path,
            id,
            { action: "approve", changes },
            Effect.gen(function* () {
              const ready = jpeg ? yield* writeCover(id, read, { mime: "image/jpeg", bytes: jpeg }) : read
              yield* fs.move(fromVaultPath(vault, path), target).pipe(
                failed(path),
                // The new cover stays; show the file as it now is.
                Effect.tapError(() => inbox.accept(ready)),
              )
              yield* inbox.moved(path, { ...ready, path: to })
              return { path: to, entry: id }
            }),
          )
        }),
      )

    const moveTrack = Effect.fnUntraced(function* (read: CachedRead, to: string) {
      yield* fs.move(fromVaultPath(vault, read.path), fromVaultPath(vault, to)).pipe(failed(read.path))
      yield* inbox.moved(read.path, { ...read, path: to })
    })

    const unprocess = (path: string) =>
      asOneChange(
        Effect.gen(function* () {
          const notThere = new NotReady({ path, reason: "That track isn’t in the Library." })
          const [room, ...rest] = path.split("/")
          if (room !== basename(vault.library) || rest.length === 0 || isIgnoredPath(rest)) return yield* notThere
          if (!isAudioFile(path)) return yield* notThere
          const info = yield* fs.stat(fromVaultPath(vault, path)).pipe(Effect.mapError(() => notThere))
          if (info.isDirectory) return yield* notThere

          const read = yield* inbox.readAt(path, info)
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
            { action: "unprocess", changes: [{ move: { from: path, to, identity: read.identity } }] },
            Effect.as(moveTrack(read, to), { path: to, entry: id }),
          )
        }),
      )

    /** The Inbox takes any name, so a clash only needs a number. */
    const freeName = Effect.fnUntraced(function* (folder: string, name: string) {
      const ext = extname(name)
      const stem = basename(name, ext)
      let target = join(folder, name)
      for (let n = 2; yield* fs.exists(target); n++) target = join(folder, `${stem} (${n})${ext}`)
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
      const read = yield* inbox.readAt(path, info)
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
          const id = yield* journal.newId

          const covers = yield* Effect.forEach(entry.changes.filter(isCover), (change) =>
            coverUndo(id, entry.id, change, now(whereAfter(entry.changes, change))),
          )

          const moves = yield* Effect.forEach(entry.changes.filter(isMove).toReversed(), ({ move }) =>
            Effect.gen(function* () {
              const { identity } = yield* left(move.to, move.identity)
              let to = move.from
              if (yield* fs.exists(fromVaultPath(vault, to))) {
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
              for (const { move } of moves) yield* moveTrack(yield* left(move.from, move.identity), move.to)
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

    return { approve, unprocess, setCover, undo, getCover }
  })

const notReadyReason = (track: InboxTrack): string =>
  track.state === "unplayable"
    ? "Muse can’t play that file."
    : `Still needs ${track.missing.map(({ field, reason }) => (reason === "missing" ? field : `a better ${field}`)).join(", ")}.`
