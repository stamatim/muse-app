import { Effect, Semaphore } from "effect"
import { randomUUID } from "node:crypto"
import { basename, dirname, extname, join } from "node:path"
import { ChangeFailed, CoverRejected, type InboxTrack, MAX_COVER_BYTES, NameTaken, NotReady } from "@muse/contract"

import { isAudioFile } from "./audio.ts"
import { normaliseCover, thumbnail } from "./cover.ts"
import { MuseFs } from "./fs.ts"
import { IdentityEngine } from "./identity.ts"
import type { Inbox } from "./inbox.ts"
import { isIgnoredPath } from "./inbox-files.ts"
import { type JournalChange, openJournal } from "./journal.ts"
import { readSources } from "./muse-system.ts"
import type { CachedRead } from "./track-cache.ts"
import { fromVaultPath, toVaultPath, type Vault } from "./vault.ts"

const THUMBNAIL_SIDE = 96

/** Everything that changes a track's file or place. One change at a time, and never cut off halfway. */
export const openProcessing = (vault: Vault, inbox: Inbox) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    const journal = yield* openJournal(vault)
    const changing = yield* Semaphore.make(1)

    /** A page reload interrupts its requests. A change that has begun still finishes. */
    const asOneChange = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      changing.withPermits(1)(Effect.uninterruptible(effect))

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
     * Writes a cover into a copy, checks the copy still holds the same audio, then swaps it in.
     * The original is untouched until the copy is known to be good.
     */
    const writeCover = Effect.fnUntraced(function* (read: CachedRead, jpeg: Uint8Array) {
      const path = fromVaultPath(vault, read.path)
      const copy = join(dirname(path), `.${randomUUID()}.muse-partial${extname(path)}`)
      return yield* Effect.gen(function* () {
        yield* fs.copyFile(path, copy).pipe(failed(read.path))
        yield* identity.writeCover(copy, "image/jpeg", jpeg).pipe(failed(read.path))
        const info = yield* fs.stat(copy).pipe(failed(read.path))
        const after = yield* inbox.decode(copy, info)
        if (!after.playable || after.identity !== read.identity) {
          return yield* new ChangeFailed({ path: read.path, reason: "Writing the cover would have changed the audio." })
        }
        yield* fs.move(copy, path).pipe(failed(read.path))
        return { ...after, path: read.path }
      }).pipe(Effect.onError(() => Effect.ignore(fs.remove(copy))))
    })

    const coverBytes = (path: string) =>
      identity.readCover(fromVaultPath(vault, path)).pipe(Effect.map((cover) => cover?.bytes ?? null))

    /** The journal's record of a cover about to be replaced, with the old one kept. */
    const coverChange = (id: string, path: string) =>
      Effect.gen(function* () {
        const before = yield* coverBytes(path)
        const change: JournalChange = { cover: { path, before: before ? yield* journal.keepCover(id, before) : null } }
        return change
      }).pipe(failed(path))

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

          const bytes = yield* coverBytes(path).pipe(failed(path))
          const jpeg = bytes
            ? yield* normaliseCover(bytes).pipe(
                Effect.mapError((problem) => new NotReady({ path, reason: `The cover is ${problem}.` })),
              )
            : null

          const id = yield* journal.newId
          const changes: JournalChange[] = jpeg ? [yield* coverChange(id, path)] : []
          changes.push({ move: { from: path, to } })

          return yield* journaled(
            path,
            id,
            { action: "approve", changes },
            Effect.gen(function* () {
              const ready = jpeg ? yield* writeCover(read, jpeg) : read
              yield* fs.move(fromVaultPath(vault, path), target).pipe(
                failed(path),
                // The new cover stays; show the file as it now is.
                Effect.tapError(() => inbox.accept(ready)),
              )
              yield* inbox.moved(path, { ...ready, path: to })
              return to
            }),
          )
        }),
      )

    const unprocess = (path: string) =>
      asOneChange(
        Effect.gen(function* () {
          const notThere = new NotReady({ path, reason: "That track isn’t in the Library." })
          const [room, ...rest] = path.split("/")
          if (room !== basename(vault.library) || rest.length === 0 || isIgnoredPath(rest)) return yield* notThere
          if (!isAudioFile(path)) return yield* notThere
          const from = fromVaultPath(vault, path)
          const info = yield* fs.stat(from).pipe(Effect.mapError(() => notThere))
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

          return yield* journaled(
            path,
            yield* journal.newId,
            { action: "unprocess", changes: [{ move: { from: path, to } }] },
            Effect.gen(function* () {
              yield* fs.move(from, target).pipe(failed(path))
              yield* inbox.moved(path, { ...read, path: to })
              return to
            }),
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
          yield* journaled(
            path,
            id,
            { action: "set cover", changes: [yield* coverChange(id, path)] },
            Effect.flatMap(writeCover(read, jpeg ?? image), inbox.accept),
          )
        }),
      )

    const getCover = Effect.fnUntraced(
      function* (path: string, size: "small" | "full") {
        if (!(yield* inbox.find(path))) return null
        const bytes = yield* coverBytes(path)
        if (!bytes) return null
        // Always sent as JPEG, so a picture's claimed type never reaches the page.
        return { mime: "image/jpeg", bytes: yield* thumbnail(bytes, size === "small" ? THUMBNAIL_SIDE : 640) }
      },
      Effect.catch(() => Effect.succeed(null)),
    )

    return { approve, unprocess, setCover, getCover }
  })

const notReadyReason = (track: InboxTrack): string =>
  track.state === "unplayable"
    ? "Muse can’t play that file."
    : `Still needs ${track.missing.map(({ field, reason }) => (reason === "missing" ? field : `a better ${field}`)).join(", ")}.`
