import { Effect, Result, Semaphore } from "effect"
import { basename, dirname, extname, join, sep } from "node:path"
import {
  ChangeFailed,
  type ApprovedAll,
  type ColdReason,
  type ConflictChoice,
  CoverRejected,
  type HistoryEntry,
  type InboxKeeper,
  type InboxTrack,
  MAX_COVER_BYTES,
  type Moved,
  NameTaken,
  NotReady,
  NotWriter,
  type RekordboxUse,
  type Origin,
  type SwapChoice,
  type SyncConflict,
  type TagEdits,
  type TagField,
  type Undone,
  type VersionChoice,
} from "@muse/contract"

import { formatFromPath, isAudioFile } from "./audio.ts"
import { type CatalogRecord, type RecordedTrack, NO_RECORD, withAsked } from "./catalog-record.ts"
import type { Conflicts } from "./conflicts.ts"
import { normaliseCover, thumbnail } from "./cover.ts"
import { MuseFs } from "./fs.ts"
import { type Enriching, isEnriched } from "./enrichment-rules.ts"
import { IdentityEngine } from "./identity.ts"
import { type Inbox, isConverted, type Seen } from "./inbox.ts"
import { isIgnoredPath } from "./inbox-files.ts"
import {
  type ConvertChange,
  type CoverChange,
  isConvert,
  isCover,
  isMatch,
  isMove,
  isSameDecision,
  isTags,
  isVersion,
  type Journal,
  type JournalChange,
  type MatchChange,
  partialCopy,
  sha256,
  type TagsChange,
  type UnmadeChange,
  type VersionChange,
} from "./journal.ts"
import {
  type RecordedCatalog,
  readEdits,
  readLeaveAlone,
  readSaid,
  readSources,
  readVersionLinks,
  rememberSource,
  setCatalogRecord,
  setLeaveAlone,
} from "./muse-system.ts"
import { changesTo, cleanEdits, fieldsOf, hasTags, originWithoutYou, pickTags } from "./origins.ts"
import type { Beatport } from "./ports.ts"
import { keyOf, spotifyKeyOf } from "./matching.ts"
import type { Rekordbox } from "./rekordbox.ts"
import type { Stored } from "./stored.ts"
import type { CachedRead } from "./track-cache.ts"
import type { Tracks } from "./tracks.ts"
import { fromVaultPath, toVaultPath, type Vault } from "./vault.ts"
import { versionLikeness } from "./versions.ts"
import { bestOf, formatRank, type Works } from "./works.ts"

const THUMBNAIL_SIDE = 96

/** Cold storage's folders say why a file is there (ADR-0005). */
export const COLD_FOLDERS: Record<ColdReason, string> = {
  duplicate: "Duplicates",
  replaced: "Replaced",
  version: "Old versions",
  conflict: "Conflicts",
}

/** Both lists, without a second file at the same path. */
const withoutRepeats = (first: readonly CachedRead[], then: readonly CachedRead[]): CachedRead[] => [
  ...first,
  ...then.filter((read) => !first.some(({ path }) => path === read.path)),
]

/** An Inbox or Library track, with the read it is based on. */
type Found = Seen & { readonly read: CachedRead }

type Refused = ApprovedAll["refused"][number]

/** A Library track's catalogs are never asked. */
const NOT_ENRICHING: Enriching = { beatport: false, spotify: false }

/** Null takes the cover out. */
type NewCover = { readonly mime: string; readonly bytes: Uint8Array } | null

/** What an Inbox WIP is to the Library's WIPs (#70). */
export type Versions = {
  /** The one the Version link card asks about. Null once the user has linked this Work to one. */
  readonly suggested: CachedRead | null
  /** The Library files of the Works the user said this is a newer Version of. */
  readonly linked: readonly CachedRead[]
}

const NO_VERSIONS: Versions = { suggested: null, linked: [] }

/** Where an action left the file that one of its changes was made to. */
const whereAfter = (changes: readonly JournalChange[], path: string): string =>
  changes.filter(isMove).reduce((at, { move }) => (move.from === at ? move.to : at), path)

/** Everything that changes a track's file or place. One change at a time, and never cut off halfway. */
export const openProcessing = (
  vault: Vault,
  tracks: Tracks,
  stored: Stored,
  inbox: Inbox,
  works: Works,
  journal: Journal,
  rekordbox: Rekordbox,
  beatport: Pick<Beatport["Service"], "cover">,
  conflicts: Conflicts,
  /** Asked before each change. */
  mayChange: Effect.Effect<void, NotWriter>,
) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    const changing = yield* Semaphore.make(1)
    /** So an undo never runs into the middle of approving several, or the other way round. */
    const inTurn = yield* Semaphore.make(1)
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

    /** Whether a path names a file inside the Library. */
    const isLibraryPath = (path: string): boolean => {
      const [first, ...rest] = path.split("/")
      return first === basename(vault.library) && rest.length > 0 && !isIgnoredPath(rest)
    }

    /**
     * A Library track as the inspector shows it, and the read it is based on. Null when nothing has been read there.
     * Never enriched, which is the Inbox's work, so the Inbox's lane, match and filename are left out.
     */
    const libraryTrackAt = Effect.fnUntraced(function* (path: string) {
      const read = isLibraryPath(path) ? tracks.reads.get(path) : undefined
      if (!read) return null
      const sources = read.identity
        ? yield* readSources(vault.settings, read.identity).pipe(Effect.provideService(MuseFs, fs), failed(path))
        : {}
      const seen = yield* inbox.seeNow(read, sources[read.format] ?? "Other", NOT_ENRICHING).pipe(failed(path))
      const track: InboxTrack = { ...seen.track, lane: null, match: null, spotify: null, targetName: null }
      return { ...seen, track, read } satisfies Found
    })

    /** The Inbox track and the read it is based on, if the file is still the one the UI is showing. */
    const current = Effect.fnUntraced(function* (path: string) {
      const found = yield* inbox.find(path)
      if (!found) return yield* new NotReady({ path, reason: "That track isn’t in the Inbox any more." })
      if (found.track.state === "reading" || !(yield* tracks.isCurrent(found.read))) {
        yield* inbox.look(path)
        return yield* new NotReady({ path, reason: "The file just changed. Muse is reading it again." })
      }
      // What the Work's file says may have been changed by hand, or be unreadable, since the track was shown.
      const seen = yield* inbox.seeNow(found.read, found.track.source).pipe(failed(path))
      if (!hasTags(found.track.tags, seen.track.tags) || found.track.revision !== seen.track.revision) {
        yield* inbox.look(path)
        return yield* new NotReady({ path, reason: "Its tags just changed. Look at them again." })
      }
      return { ...seen, read: found.read } satisfies Found
    })

    /** Beatport's cover for a track, ready to embed. Null when the file's own is the one that counts. */
    const catalogCover = Effect.fnUntraced(function* ({ track: { path }, coverUrl }: Found) {
      if (!coverUrl) return null
      const gone = new NotReady({ path, reason: "Its cover can’t be downloaded from Beatport right now." })
      const bytes = yield* tracks.cover(coverUrl)
      if (!bytes) return yield* gone
      return (yield* normaliseCover(bytes).pipe(Effect.mapError(() => gone))) ?? bytes
    })

    const editsOf = (read: CachedRead) =>
      readEdits(vault.settings, read.identity).pipe(Effect.provideService(MuseFs, fs), failed(read.path))

    /**
     * Writes a cover, tags or both into a copy, checks the copy still holds the same audio, then swaps it in.
     * The original is untouched until the copy is known to be good.
     */
    const rewrite = Effect.fnUntraced(function* (
      id: string,
      read: CachedRead,
      next: { readonly cover?: NewCover; readonly tags?: TagEdits },
    ) {
      const path = fromVaultPath(vault, read.path)
      const copy = partialCopy(id, path)
      const { cover, tags = {} } = next
      return yield* Effect.gen(function* () {
        yield* fs.copyFile(path, copy).pipe(failed(read.path))
        if (cover !== undefined) {
          yield* (cover ? identity.writeCover(copy, cover.mime, cover.bytes) : identity.removeCover(copy)).pipe(
            failed(read.path),
          )
        }
        if (fieldsOf(tags).length > 0) {
          yield* identity.readTags(copy).pipe(
            Effect.flatMap((now) => identity.writeTags(copy, { ...now, ...tags })),
            failed(read.path),
          )
        }
        const info = yield* fs.stat(copy).pipe(failed(read.path))
        const after = yield* tracks.decode(copy, info)
        if (!after.playable || after.identity !== read.identity) {
          return yield* new ChangeFailed({ path: read.path, reason: "Writing it would have changed the audio." })
        }
        if (!hasTags(after.tags, tags)) {
          return yield* new ChangeFailed({ path: read.path, reason: "The file can’t hold those tags." })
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
    const coverChange = (id: string, read: CachedRead, after: Uint8Array | null, own?: CoverChange["cover"]["own"]) =>
      Effect.gen(function* () {
        const before = yield* coverOf(read.path)
        if (before) yield* journal.keepCover(id, before.bytes)
        const change: CoverChange = {
          cover: {
            path: read.path,
            identity: read.identity,
            before: before && { mime: before.mime },
            after: after && sha256(after),
            ...(own && own.before !== own.after ? { own } : {}),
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
      yield* conflicts.moved(read.path, { ...read, path: to })
    })

    /**
     * Refuses to move a file that has a Sync conflict copy beside it (#69), which the move would leave behind with
     * nothing to be a copy of.
     */
    const noConflict = Effect.fnUntraced(function* (path: string, about: string = path) {
      if (!(yield* conflicts.isConflicted(path))) return
      const whose = path === about ? "It has" : `${basename(path)} has`
      return yield* new NotReady({ path: about, reason: `${whose} a Sync conflict. Keep one version first.` })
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

    /** Every Library file, read and playable, of a Work other than this one. */
    const otherWorksInLibrary = (identity: string) =>
      [...tracks.reads.values()].filter(
        (other) => isLibraryPath(other.path) && other.playable && other.identity !== "" && other.identity !== identity,
      )

    /**
     * The Library WIPs an Inbox WIP has been linked to as a newer Version, or that the Version link card asks about:
     * the likeliest by artist and title, of those the user hasn't answered about yet.
     */
    const versionsOf = Effect.fnUntraced(function* ({ track, read }: Pick<Found, "track" | "read">) {
      if (track.source !== "WIP" || track.state !== "read" || !read.identity) return NO_VERSIONS
      const links = yield* readVersionLinks(vault.settings, read.identity).pipe(
        Effect.provideService(MuseFs, fs),
        failed(read.path),
      )
      const others = otherWorksInLibrary(read.identity)
      const linked = others.filter(({ identity }) => links[identity] === "linked")
      if (Object.values(links).includes("linked")) return { suggested: null, linked }
      const alike = others
        .flatMap((other) => {
          const score = other.identity in links ? 0 : versionLikeness(track.tags, other.tags)
          return score > 0 ? [{ other, score }] : []
        })
        .sort((a, b) => b.score - a.score || (a.other.path < b.other.path ? -1 : 1))
      for (const { other } of alike) {
        // A Library file is a WIP only when its Work's file says so. One that can't be read is not offered.
        const sources = yield* readSources(vault.settings, other.identity).pipe(
          Effect.provideService(MuseFs, fs),
          Effect.catch(() => Effect.succeed<Record<string, string>>({})),
        )
        if (Object.values(sources).includes("WIP")) return { suggested: other, linked }
      }
      return { suggested: null, linked }
    })

    /** The Library's files of this Work, and of the old Versions it replaces. */
    const copiesOf = Effect.fnUntraced(function* (found: Pick<Found, "track" | "read">) {
      const same = yield* works.inLibrary()(found.read)
      const { linked } = yield* versionsOf(found)
      return withoutRepeats(same, linked)
    })

    /** The Library's files of this Work and its old Versions, known to be what they were when they were compared. */
    const keepersOf = Effect.fnUntraced(function* (found: Found, also: readonly CachedRead[] = []) {
      const { read } = found
      const left = stored.libraryLeft()
      if (left !== 0) {
        const count = left === null ? "" : ` ${left} ${left === 1 ? "file" : "files"} to go.`
        return yield* new NotReady({
          path: read.path,
          reason: `Muse is still reading the Library to check for duplicates.${count}`,
        })
      }
      const linked = yield* copiesOf(found)
      const copies = withoutRepeats(linked, also)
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

    /** Downloads a cover that has left the cache. Not part of a change, so nothing waits for the network. */
    const fetchCover = Effect.fnUntraced(
      function* (path: string) {
        const found = yield* inbox.find(path)
        if (!found) return
        const { coverUrl } = yield* inbox.seeNow(found.read, found.track.source)
        if (!coverUrl || (yield* tracks.hasCover(coverUrl))) return
        const bytes = yield* beatport.cover(coverUrl)
        if (bytes) yield* tracks.keepCover(coverUrl, bytes)
      },
      (effect) => Effect.ignore(effect),
    )

    /**
     * A WAV's samples in an AIFF beside `target`, with these tags and cover, known to be the same audio. The WAV is
     * untouched, and the AIFF is hidden until it is moved into place.
     */
    const convertCopy = Effect.fnUntraced(function* (
      id: string,
      read: CachedRead,
      target: string,
      tags: TagEdits,
      art: NewCover,
    ) {
      const copy = partialCopy(id, target)
      return yield* Effect.gen(function* () {
        yield* identity
          .convertWavToAiff(fromVaultPath(vault, read.path), copy)
          .pipe(
            Effect.mapError(
              ({ cause }) =>
                new ChangeFailed({ path: read.path, reason: `Muse can’t make an AIFF of it without loss. ${cause}` }),
            ),
          )
        if (art) yield* identity.writeCover(copy, art.mime, art.bytes).pipe(failed(read.path))
        yield* identity.readTags(copy).pipe(
          Effect.flatMap((now) => identity.writeTags(copy, { ...now, ...tags })),
          failed(read.path),
        )
        const after = yield* tracks.decode(copy, yield* fs.stat(copy).pipe(failed(read.path)))
        if (!after.playable || after.identity !== read.identity) {
          return yield* new ChangeFailed({ path: read.path, reason: "Converting it would have changed the audio." })
        }
        if (!hasTags(after.tags, tags)) {
          return yield* new ChangeFailed({ path: read.path, reason: "The AIFF can’t hold those tags." })
        }
        if (!(yield* tracks.isCurrent(read))) {
          return yield* new ChangeFailed({ path: read.path, reason: "The file changed in the meantime." })
        }
        return { copy, after }
      }).pipe(Effect.onError(() => Effect.ignore(fs.remove(copy))))
    })

    /**
     * Renames and moves a Ready track into the Library. What it replaces goes to Cold storage: the Keeper it replaces
     * to Replaced, an old Version to Old versions. A WIP's WAV goes in as an AIFF, and the WAV to Replaced. `link` is
     * the user linking it to an old Version, recorded once the files have moved.
     */
    const admit = Effect.fnUntraced(function* (
      found: Found,
      copies: readonly CachedRead[],
      action: "approve" | "replace" | "link",
      batch: string | null = null,
      link: VersionChange | null = null,
    ) {
      const { track, read } = found
      const { path } = track
      if (track.lane !== "ready" || !track.targetName) {
        return yield* new NotReady({ path, reason: notReadyReason(track) })
      }
      yield* noConflict(path)
      for (const copy of copies) yield* noConflict(copy.path, path)
      const target = join(vault.library, track.targetName)
      const to = toVaultPath(vault, target)
      const makesWay = copies.some((copy) => copy.path === to)
      if (!makesWay && (yield* fs.exists(target))) return yield* new NameTaken({ path, taken: to })

      const cover = yield* coverOf(path).pipe(failed(path))
      const theirs = yield* catalogCover(found)
      const isEmbedded = theirs !== null && cover !== null && sha256(theirs) === sha256(cover.bytes)
      const own =
        cover && !theirs
          ? yield* normaliseCover(cover.bytes).pipe(
              Effect.mapError((problem) => new NotReady({ path, reason: `The cover is ${problem}.` })),
            )
          : null
      const jpeg = isEmbedded ? null : (theirs ?? own)

      const out: { read: CachedRead; to: string }[] = []
      const same = yield* works.inLibrary()(read)
      for (const copy of copies) {
        const taken = out.map((move) => fromVaultPath(vault, move.to))
        const reason = same.some(({ path }) => path === copy.path) ? "replaced" : "version"
        out.push({ read: copy, to: yield* coldPlace(reason, copy.path, taken) })
      }

      const id = yield* journal.newId
      const linking: readonly JournalChange[] = link ? [link] : []
      const recordLink = link ? journal.keepVersion(link).pipe(failed(path)) : Effect.void

      if (isConverted(track.source, read.format)) {
        const taken = out.map((move) => fromVaultPath(vault, move.to))
        const aside = yield* coldPlace("replaced", path, taken)
        const art: NewCover = theirs
          ? { mime: "image/jpeg", bytes: theirs }
          : own
            ? { mime: "image/jpeg", bytes: own }
            : cover
        const made: ConvertChange = { convert: { from: path, to, identity: read.identity } }
        const changes: readonly JournalChange[] = [
          ...out.map(({ read, to }) => ({ move: { from: read.path, to, identity: read.identity } })),
          made,
          { move: { from: path, to: aside, identity: read.identity } },
          ...linking,
        ]
        const [first, ...rest] = changes
        return yield* journaled(
          path,
          id,
          { action, ...(batch === null ? {} : { batch }), changes: [first!, ...rest] },
          Effect.gen(function* () {
            const { copy, after } = yield* convertCopy(id, read, target, track.tags, art)
            // Un-processing the AIFF takes it back to its Source's folder.
            yield* rememberSource(vault.settings, read.identity, "aiff", track.source).pipe(
              Effect.provideService(MuseFs, fs),
              Effect.onError(() => Effect.ignore(fs.remove(copy))),
              failed(path),
            )
            yield* moveAll(out).pipe(Effect.onError(() => Effect.ignore(fs.remove(copy))))
            yield* fs.move(copy, target).pipe(failed(path))
            yield* inbox.accept({ ...after, path: to })
            yield* moveTrack(read, aside)
            yield* noLongerLeftAlone(read)
            yield* recordLink
            return { path: to, entry: id }
          }),
        )
      }

      const moves = [
        ...out.map(({ read, to }) => ({ move: { from: read.path, to, identity: read.identity } })),
        { move: { from: path, to, identity: read.identity } },
      ] as const
      // What the user edited may have been overwritten in the file since, and Beatport's values aren't in it yet.
      const drifted = changesTo(read.tags, track.tags)
      const retags = fieldsOf(drifted).length > 0
      const changes: readonly JournalChange[] = [
        ...(retags
          ? [
              {
                tags: { path, identity: read.identity, before: pickTags(read.tags, drifted), after: drifted },
              },
            ]
          : []),
        ...(jpeg ? [yield* coverChange(id, read, jpeg)] : []),
        ...moves,
        ...linking,
      ]
      const [first, ...rest] = changes

      return yield* journaled(
        path,
        id,
        { action, ...(batch === null ? {} : { batch }), changes: [first!, ...rest] },
        Effect.gen(function* () {
          const ready =
            jpeg || retags
              ? yield* rewrite(id, read, {
                  tags: drifted,
                  ...(jpeg ? { cover: { mime: "image/jpeg", bytes: jpeg } } : {}),
                })
              : read
          yield* moveAll([...out, { read: ready, to }]).pipe(
            // The new cover and tags stay; show the file as it now is.
            Effect.tapError(() => inbox.accept(ready)),
          )
          yield* noLongerLeftAlone(read)
          yield* recordLink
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

    const approve = (path: string, batch: string | null = null, admitted: ReadonlySet<string> = new Set()) =>
      Effect.andThen(
        fetchCover(path),
        asOneChange(
          Effect.gen(function* () {
            const found = yield* current(path)
            const { suggested } = yield* versionsOf(found)
            if (suggested) {
              const reason = `Say whether it’s a new Version of ${basename(suggested.path)} first.`
              return yield* new NotReady({ path, reason })
            }
            const copies = yield* keepersOf(found)
            const sibling = copies.find((copy) => admitted.has(copy.path))
            if (sibling) {
              const reason = `${basename(sibling.path)} is the same recording and was approved instead.`
              return yield* new NotReady({ path, reason })
            }
            if (copies.length > 0 && !(yield* isClear(copies))) {
              const use = yield* useOf(copies)
              return yield* new NotReady({ path, reason: askFirst(use) })
            }
            return yield* admit(found, copies, "approve", batch)
          }),
        ),
      )

    /** Best format first, so of two files of one Work it is the better that gets in. */
    const approveAll = (paths: readonly string[]) =>
      inTurn.withPermits(1)(
        Effect.gen(function* () {
          yield* asOneChange(Effect.void)
          const batch = yield* journal.newId
          const order = yield* Effect.forEach(new Set(paths), (path) =>
            Effect.map(inbox.find(path), (found) => ({ path, rank: found ? formatRank(found.read.format) : 0 })),
          )
          const approved: Moved[] = []
          const refused: Refused[] = []
          for (const { path } of order.sort((a, b) => b.rank - a.rank)) {
            const result = yield* Effect.result(approve(path, batch, new Set(approved.map(({ path }) => path))))
            if (Result.isSuccess(result)) approved.push(result.success)
            else refused.push({ path, error: result.failure })
          }
          return { batch, approved, refused }
        }),
      )

    /** The user's answer to a swap that Muse won't make on its own. */
    const resolveCard = (path: string, choice: SwapChoice, shown: InboxKeeper) =>
      Effect.andThen(
        choice === "swap" ? fetchCover(path) : Effect.void,
        asOneChange(
          Effect.gen(function* () {
            const found = yield* current(path)
            const copies = yield* keepersOf(found)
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
        ),
      )

    /**
     * The user's answer to a Version link card. Linked, the WIP replaces the old Version at once if it can: it has every
     * Required field and rekordbox doesn't have the old one. Otherwise the link is kept, and it replaces it once it can,
     * or asks on an Upgrade available card.
     */
    const resolveVersion = (path: string, choice: VersionChoice, shown: string) =>
      Effect.andThen(
        choice === "link" ? fetchCover(path) : Effect.void,
        asOneChange(
          Effect.gen(function* () {
            const found = yield* current(path)
            const { suggested } = yield* versionsOf(found)
            if (!suggested || suggested.path !== shown || !(yield* tracks.isCurrent(suggested))) {
              return yield* new NotReady({
                path,
                reason: "The Library changed since you saw the card. Look at it again.",
              })
            }
            const link: VersionChange = {
              version: {
                path,
                identity: found.read.identity,
                of: suggested.identity,
                before: null,
                after: choice === "link" ? "linked" : "separate",
              },
            }
            if (choice === "link") {
              const old = otherWorksInLibrary(found.read.identity).filter(
                ({ identity }) => identity === suggested.identity,
              )
              const copies = yield* keepersOf(found, old)
              if (found.track.lane === "ready" && (yield* isClear(copies))) {
                return yield* admit(found, copies, "link", null, link)
              }
            }
            const id = yield* journal.newId
            yield* journaled(
              path,
              id,
              { action: choice, changes: [link] },
              journal.keepVersion(link).pipe(failed(path), Effect.andThen(tracks.changed)),
            )
            return { path, entry: id }
          }),
        ),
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
          const copies = yield* keepersOf(found)
          // The user linked it to an old Version, so it replaces that as soon as it can, and is never a Duplicate.
          if ((yield* versionsOf(found)).linked.length > 0) {
            if (track.lane === "ready" && (yield* isClear(copies))) yield* admit(found, copies, "replace")
            return
          }
          const keeper = bestOf(copies)
          const isBetter = !keeper || formatRank(read.format) > formatRank(keeper.format)
          if (keeper && isBetter && (yield* isClear(copies))) {
            return yield* Effect.asVoid(admit(found, copies, "replace"))
          }
          if (isBetter && !(yield* hasBetterTwin(found))) return
          if (yield* conflicts.isConflicted(path)) return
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
          yield* noConflict(path)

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

    /** Sends an Unplayable Inbox file to the OS Trash (#71). The user has been asked. */
    const trashUnplayable = (path: string) =>
      asOneChange(
        Effect.gen(function* () {
          const found = yield* inbox.find(path)
          if (!found) return yield* new NotReady({ path, reason: "That track isn’t in the Inbox any more." })
          if (found.track.state !== "unplayable") {
            return yield* new NotReady({ path, reason: "Only a file that won’t play can be moved to the Trash." })
          }
          // Syncthing may have brought a good copy since the card was shown.
          if (!(yield* tracks.isCurrent(found.read))) {
            yield* inbox.look(path)
            return yield* new NotReady({ path, reason: "The file just changed. Muse is reading it again." })
          }
          const id = yield* journal.newId
          yield* journaled(
            path,
            id,
            { action: "trash", changes: [{ trash: { path } }] },
            fs.trash(fromVaultPath(vault, path)).pipe(failed(path), Effect.andThen(inbox.look(path))),
          )
          return { entry: id }
        }),
      )

    const restore = (path: string) => toInbox(path, vault.coldStorage, "restore")

    /**
     * The user's answer to a Sync conflict card (#69). The version kept ends up at the original's path; the other goes
     * to Cold storage, named as the original is.
     */
    const resolveConflict = (path: string, keep: ConflictChoice, shown: SyncConflict) =>
      asOneChange(
        Effect.gen(function* () {
          const found = yield* conflicts.find(path)
          if (!found) return yield* new NotReady({ path, reason: "That Sync conflict isn’t there any more." })
          const { conflict, copy, original } = found
          const isCurrent = (yield* tracks.isCurrent(copy)) && (yield* tracks.isCurrent(original))
          if (!isCurrent || !Bun.deepEquals(conflict, shown)) {
            yield* conflicts.look(fromVaultPath(vault, path))
            return yield* new NotReady({
              path,
              reason: "One of the versions changed since you saw the card. Look at it again.",
            })
          }
          const aside = yield* coldPlace("conflict", original.path)
          const moves =
            keep === "original"
              ? [{ read: copy, to: aside }]
              : [
                  { read: original, to: aside },
                  { read: copy, to: original.path },
                ]
          const [first, ...rest] = moves.map(({ read, to }) => ({
            move: { from: read.path, to, identity: read.identity },
          }))
          const id = yield* journal.newId
          yield* journaled(path, id, { action: "conflict", changes: [first!, ...rest] }, moveAll(moves))
          return { path: original.path, entry: id }
        }),
      )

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
          const { track, read, work } = yield* inPlace(path)
          if (track.state === "unplayable" || !read.identity) {
            return yield* new NotReady({ path, reason: "Muse can’t read that file." })
          }
          const jpeg = yield* normaliseCover(image).pipe(
            Effect.mapError((reason) => new CoverRejected({ path, reason })),
          )
          const id = yield* journal.newId
          const cover = { mime: "image/jpeg", bytes: jpeg ?? image }
          const change = yield* coverChange(id, read, cover.bytes, {
            before: work.ownCovers.includes(formatFromPath(path)),
            after: true,
          })
          yield* journaled(
            path,
            id,
            { action: "set cover", changes: [change] },
            Effect.gen(function* () {
              yield* journal.keepOwnCover(change, "after").pipe(failed(path))
              yield* showEdited(yield* rewrite(id, read, { cover }))
            }),
          )
        }),
      )

    /** Gives a track these tags. Those in `edits` are the user's from then on; the others are no longer. */
    const changeTags = Effect.fnUntraced(function* ({ read }: Found, after: TagEdits, edits: TagEdits) {
      const { path } = read
      const kept = yield* editsOf(read)
      const change: TagsChange = {
        tags: {
          path,
          identity: read.identity,
          before: pickTags(read.tags, after),
          after,
          edits: { before: pickTags(kept, after), after: edits },
        },
      }
      const id = yield* journal.newId
      yield* journaled(
        path,
        id,
        { action: "edit", changes: [change] },
        Effect.gen(function* () {
          yield* journal.keepEdits(change, "after").pipe(failed(path))
          yield* showEdited(hasTags(read.tags, after) ? read : yield* rewrite(id, read, { tags: after }))
        }),
      )
      return { entry: id }
    })

    /**
     * An Inbox or Library track whose tags or cover can be changed where it is. Only those changes take a Library
     * path: anything that moves a file or asks a catalog stays with `current`, which knows only the Inbox.
     */
    const inPlace = Effect.fnUntraced(function* (path: string) {
      if (!isLibraryPath(path)) return yield* current(path)
      const found = yield* libraryTrackAt(path)
      if (!found) return yield* new NotReady({ path, reason: "That track isn’t in the Library any more." })
      if (!(yield* tracks.isCurrent(found.read))) {
        return yield* new NotReady({ path, reason: "The file just changed. Muse is reading it again." })
      }
      return found
    })

    const decoded = (path: string, found: Found) =>
      found.track.state === "unplayable" || !found.read.identity
        ? Effect.fail(new NotReady({ path, reason: "Muse can’t read that file." }))
        : Effect.succeed(found)

    /** A track whose tags can be changed. */
    const editable = (path: string) => Effect.flatMap(inPlace(path), (found) => decoded(path, found))

    /** An Inbox track whose match can be changed. */
    const matchable = (path: string) => Effect.flatMap(current(path), (found) => decoded(path, found))

    const editTags = (path: string, edits: TagEdits) =>
      asOneChange(
        Effect.gen(function* () {
          const found = yield* editable(path)
          const after = changesTo(found.track.tags, yield* cleanEdits(path, edits))
          return fieldsOf(after).length === 0 ? null : yield* changeTags(found, after, after)
        }),
      )

    const useValue = (path: string, field: TagField, origin: Origin) =>
      asOneChange(
        Effect.gen(function* () {
          const found = yield* editable(path)
          const { track, said } = found
          if (track.origins[field] === origin) return null
          const value = said[origin]?.[field]?.trim()
          if (!value) return yield* new NotReady({ path, reason: `${origin} has nothing for that any more.` })
          // Without an edit this is the value that counts anyway, and it stays up to date.
          const isFirst = originWithoutYou(said, field) === origin
          return yield* changeTags(found, { [field]: value }, isFirst ? {} : { [field]: value })
        }),
      )

    const readRecord = (read: CachedRead) =>
      readSaid(vault.settings, read.identity).pipe(
        Effect.map(({ beatport }) => beatport),
        Effect.provideService(MuseFs, fs),
        failed(read.path),
      )

    const changeMatch = Effect.fnUntraced(function* (
      read: CachedRead,
      before: CatalogRecord | null,
      after: CatalogRecord,
    ) {
      const { path } = read
      const change: MatchChange = { match: { path, identity: read.identity, before, after } }
      const id = yield* journal.newId
      yield* journaled(
        path,
        id,
        { action: "match", changes: [change] },
        Effect.andThen(journal.keepMatch(change).pipe(failed(path)), showEdited(read)),
      )
      return { entry: id }
    })

    const resolveMatch = (path: string, pick: string | null) =>
      asOneChange(
        Effect.gen(function* () {
          const { read, track, work } = yield* matchable(path)
          if (!track.match) return yield* new NotReady({ path, reason: "Muse doesn’t enrich that track." })
          const before = work.beatport
          const stays = before && before.candidates.length > 0 ? before.match : null
          const picked = before?.candidates.find(({ id }) => id === pick)
          if (pick !== null && !picked) {
            return yield* new NotReady({ path, reason: "The matches changed. Look at them again." })
          }
          const after: CatalogRecord = {
            ...(before ?? NO_RECORD),
            match: picked ? { ...picked, by: "you" } : stays,
            candidates: [],
            declined: !picked && !stays,
          }
          return yield* changeMatch(read, before, after)
        }),
      )

    /** Whether a track is one that catalogs may be asked about. */
    const mayMatch = Effect.fnUntraced(function* (path: string) {
      const found = yield* inbox.find(path)
      if (found?.track.state === "read" && isEnriched(found.track.source)) return
      return yield* new NotReady({ path, reason: "Muse doesn’t enrich that track." })
    })

    /** Offers what the user searched for, in place of whatever was offered before. */
    const offerMatches = (path: string, candidates: readonly RecordedTrack[]) =>
      asOneChange(
        Effect.gen(function* () {
          yield* mayMatch(path)
          const { read, track, work } = yield* matchable(path)
          const now = work.beatport ?? NO_RECORD
          const key = keyOf(inbox.queryOf(read, track.source, work))
          yield* changeMatch(read, work.beatport, { ...now, asked: withAsked(now.asked, key), candidates })
        }),
      )

    /** Keeps what a catalog said, unless the question it answers has changed since it was asked. */
    const recordMatch = (
      read: CachedRead,
      catalog: RecordedCatalog,
      key: string,
      next: (record: CatalogRecord) => CatalogRecord | null,
    ) =>
      asOneChange(
        Effect.gen(function* () {
          const found = yield* inbox.find(read.path)
          if (!found || found.read.identity !== read.identity) return
          const { work } = yield* inbox.seeNow(found.read, found.track.source).pipe(failed(read.path))
          const keyNow =
            catalog === "spotify"
              ? spotifyKeyOf(inbox.spotifyQueryOf(found.read, work))
              : keyOf(inbox.queryOf(found.read, found.track.source, work))
          if (keyNow !== key) return
          const record = next(work[catalog] ?? NO_RECORD)
          if (!record) return
          yield* setCatalogRecord(vault.settings, read.identity, catalog, record).pipe(
            Effect.provideService(MuseFs, fs),
            failed(read.path),
          )
          yield* inbox.look(read.path)
          yield* inbox.refreshWork(found.read)
        }),
      )

    const showEdited = (read: CachedRead) => Effect.andThen(inbox.accept(read), inbox.refreshWork(read))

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
      const own = cover.own && { before: cover.own.after, after: cover.own.before }
      return { read, old, isBack, change: yield* coverChange(id, read, old && old.bytes, own) }
    })

    /** What puts changed tags, and the user's edits, back. They may be back already too. */
    const tagsUndo = Effect.fnUntraced(function* ({ tags }: TagsChange, path: string) {
      const read = yield* left(path, tags.identity)
      const isBack = hasTags(read.tags, tags.before)
      const fields = { ...tags.edits?.before, ...tags.edits?.after }
      const kept = pickTags(yield* editsOf(read), fields)
      const isAs = (side: TagEdits | undefined) => Bun.deepEquals(kept, pickTags(side ?? {}, fields))
      const isSame = isAs(tags.edits?.after) || isAs(tags.edits?.before)
      if (!isSame || (!isBack && !hasTags(read.tags, tags.after))) {
        return yield* new NotReady({ path, reason: `${basename(path)} has different tags now.` })
      }
      const change: TagsChange = {
        tags: {
          path,
          identity: tags.identity,
          before: tags.after,
          after: tags.before,
          ...(tags.edits ? { edits: { before: tags.edits.after, after: tags.edits.before } } : {}),
        },
      }
      return { read, isBack, change }
    })

    /** What puts an earlier decision about matches back. What has been asked since stays known. */
    const matchUndo = Effect.fnUntraced(function* ({ match }: MatchChange, path: string) {
      const read = yield* left(path, match.identity)
      const now = yield* readRecord(read)
      if (!isSameDecision(now, match.after) && !isSameDecision(now, match.before)) {
        return yield* new NotReady({ path, reason: `${basename(path)} has a different match now.` })
      }
      const after = match.before && { ...match.before, asked: now?.asked ?? match.before.asked }
      const change: MatchChange = { match: { path, identity: match.identity, before: now, after } }
      return { read, change }
    })

    /** What puts a Version link card's answer back. It may be back already. */
    const versionUndo = Effect.fnUntraced(function* ({ version }: VersionChange) {
      const now = yield* readVersionLinks(vault.settings, version.identity).pipe(
        Effect.map((links) => links[version.of] ?? null),
        Effect.provideService(MuseFs, fs),
        failed(version.path),
      )
      if (now !== version.after && now !== version.before) {
        return yield* new NotReady({ path: version.path, reason: "What you said of its Versions has changed since." })
      }
      const change: VersionChange = { version: { ...version, before: now, after: version.before } }
      return change
    })

    /** Covers and tags go back first, so an undo cut off before the file moves can simply be tried again. */
    const undoOne = (wanted: string, isNamed: boolean) =>
      asOneChange(
        Effect.gen(function* () {
          const found = yield* journal.undoable(wanted)
          if (!found) return yield* new NotReady({ path: "", reason: "That can’t be undone any more." })
          const { entry, batch, shown, now } = found
          // ⌘Z names no file, so it must not take one from rekordbox by surprise. A Mac that only hasn't
          // checked in doesn't count, or ⌘Z would fail after every approval while that Mac is off.
          const made = entry.changes.find(isConvert)?.convert
          const leaving = [
            ...entry.changes.filter(isMove).map(({ move }) => move.to),
            ...(made ? [made.to] : []),
          ].filter((to) => to.startsWith(`${basename(vault.library)}/`))
          // Keeping one version of a Sync conflict changes no path, so rekordbox loses nothing either way.
          if (!isNamed && leaving.length > 0 && entry.action !== "conflict") {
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

          const placeNow = (path: string) => now(whereAfter(entry.changes, path))
          const covered = entry.changes.find(isCover)
          const cover = covered && (yield* coverUndo(id, entry.id, covered, placeNow(covered.cover.path)))
          const tagged = entry.changes.find(isTags)
          const tags = tagged && (yield* tagsUndo(tagged, placeNow(tagged.tags.path)))

          const decided = entry.changes.find(isMatch)
          const match = decided && (yield* matchUndo(decided, placeNow(decided.match.path)))

          const linked = entry.changes.find(isVersion)
          const version = linked && (yield* versionUndo(linked))

          // The AIFF made of a WAV goes, unless it has gone already. The WAV it was made from comes back first.
          const unmade: UnmadeChange | null =
            made && (yield* fs.exists(fromVaultPath(vault, made.to)))
              ? { unmake: { path: made.to, identity: (yield* left(made.to, made.identity)).identity } }
              : null

          const moved = entry.changes.filter(isMove).toReversed()
          const moves = yield* Effect.forEach(moved, ({ move }) =>
            Effect.gen(function* () {
              const read = yield* left(move.to, move.identity)
              const { identity } = read
              let to = move.from
              // Both versions of a Sync conflict are files of one Work, beside each other, until one is kept again.
              if (to.startsWith(`${basename(vault.library)}/`) && entry.action !== "conflict") {
                const others = (yield* works.inLibrary()(read)).filter(
                  ({ path }) => moved.every((other) => other.move.to !== path) && path !== made?.to,
                )
                if (others[0]) {
                  return yield* new NotReady({
                    path: move.to,
                    reason: `The Library has this track as ${others[0].path}.`,
                  })
                }
              }
              const makesWay = moved.some((other) => other.move.to === to) || made?.to === to
              if (!makesWay && (yield* fs.exists(fromVaultPath(vault, to)))) {
                const target = fromVaultPath(vault, to)
                if (!target.startsWith(vault.inbox + sep)) return yield* new NameTaken({ path: move.to, taken: to })
                to = toVaultPath(vault, yield* freeName(dirname(target), basename(target)))
              }
              return { move: { from: move.to, to, identity } }
            }),
          )

          // The WAV comes back before its AIFF goes, and the AIFF goes before what it replaced comes back to its name.
          const isWav = ({ move }: (typeof moves)[number]) => made !== undefined && move.to === made.from
          const firstMoves = moves.filter(isWav)
          const thenMoves = moves.filter((move) => !isWav(move))
          const changes: readonly JournalChange[] = [
            ...(tags ? [tags.change] : []),
            ...(cover ? [cover.change] : []),
            ...(match ? [match.change] : []),
            ...firstMoves,
            ...(unmade ? [unmade] : []),
            ...thenMoves,
            ...(version ? [version] : []),
          ]
          const [first, ...rest] = changes
          if (!first) return yield* new NotReady({ path: shown.to, reason: "Nothing to undo." })
          yield* journaled(
            shown.to,
            id,
            { action: "undo", undoes: entry.id, changes: [first, ...rest] },
            Effect.gen(function* () {
              if (tags) yield* journal.keepEdits(tags.change, "after").pipe(failed(shown.to))
              if (cover) yield* journal.keepOwnCover(cover.change, "after").pipe(failed(shown.to))
              if (match) yield* journal.keepMatch(match.change).pipe(failed(shown.to))
              const read = tags?.read ?? cover?.read ?? match?.read
              if (read) {
                const next = {
                  ...(cover && !cover.isBack ? { cover: cover.old } : {}),
                  ...(tags && !tags.isBack ? { tags: tags.change.tags.after } : {}),
                }
                yield* showEdited("cover" in next || "tags" in next ? yield* rewrite(id, read, next) : read)
              }
              const readyOf = (list: typeof moves) =>
                Effect.forEach(list, ({ move }) =>
                  Effect.map(left(move.from, move.identity), (read) => ({ read, to: move.to })),
                )
              const [first, then] = [yield* readyOf(firstMoves), yield* readyOf(thenMoves)]
              const ready = [...first, ...then]
              for (const { read, to } of ready) yield* leaveAlone(read, to)
              yield* moveAll(first)
              if (unmade) {
                yield* fs.remove(fromVaultPath(vault, unmade.unmake.path)).pipe(failed(unmade.unmake.path))
                yield* tracks.forget([unmade.unmake.path])
              }
              yield* moveAll(then)
              for (const { read } of ready) yield* noLongerLeftAlone(read)
              if (version) yield* journal.keepVersion(version).pipe(failed(shown.to), Effect.andThen(tracks.changed))
            }),
          )
          return { ...shown, state: "undone" as const, undoable: false, batch }
        }),
      )

    /** Several that were approved in one go are undone in one go, as far as they can be. */
    const undo = (wanted: string | null) =>
      inTurn.withPermits(1)(
        Effect.gen(function* () {
          const ids = yield* asOneChange(journal.toUndo(wanted))
          const undone: (HistoryEntry & Pick<Undone, "batch">)[] = []
          const refused: Refused[] = []
          for (const id of ids) {
            const result = yield* Effect.result(undoOne(id, id === wanted))
            if (Result.isSuccess(result)) undone.push(result.success)
            else refused.push({ path: "path" in result.failure ? result.failure.path : "", error: result.failure })
          }
          const last = undone.at(-1)
          if (last) return { ...last, count: undone.length, refused } satisfies Undone
          if (refused[0]) return yield* Effect.fail(refused[0].error)
          const reason = wanted === null ? "Nothing to undo." : "That can’t be undone any more."
          return yield* new NotReady({ path: "", reason })
        }),
      )

    const getCover = Effect.fnUntraced(
      function* (path: string, size: "small" | "full") {
        const inInbox = yield* inbox.find(path)
        const found = inInbox ? yield* inbox.seeNow(inInbox.read, inInbox.track.source) : yield* libraryTrackAt(path)
        if (!found) return null
        const { coverUrl } = found
        const theirs = coverUrl ? yield* tracks.cover(coverUrl) : null
        const cover = theirs ? { bytes: theirs } : yield* coverOf(path)
        if (!cover) return null
        // Always sent as JPEG, so a picture's claimed type never reaches the page.
        return { mime: "image/jpeg", bytes: yield* thumbnail(cover.bytes, size === "small" ? THUMBNAIL_SIDE : 640) }
      },
      Effect.catch(() => Effect.succeed(null)),
    )

    return {
      keeperOf,
      approve: (path: string) => approve(path),
      approveAll,
      resolveCard,
      resolveVersion,
      versionsOf,
      copiesOf,
      resolveConflict,
      unprocess,
      trashUnplayable,
      restore,
      resolve,
      setCover,
      editTags,
      useValue,
      resolveMatch,
      mayMatch,
      offerMatches,
      recordMatch,
      undo,
      getCover,
      /** What the inspector shows of a Library track. Null when there is none at that path. */
      libraryTrack: (path: string) =>
        libraryTrackAt(path).pipe(
          Effect.map((found) => found?.track ?? null),
          Effect.tapError((error) => Effect.logWarning(`What is known of ${path}`, error)),
          Effect.catch(() => Effect.succeed(null)),
        ),
    }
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
    : track.lane === null
      ? "Muse is still enriching it."
      : track.match?.state === "pick"
        ? "Pick a match first."
        : track.missing.length === 0
          ? "It has no match. Keep its own tags first."
          : `Still needs ${track.missing.map(({ field, reason }) => (reason === "missing" ? field : `a better ${field}`)).join(", ")}.`
