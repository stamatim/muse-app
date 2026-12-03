import { Effect, Semaphore, SubscriptionRef } from "effect"
import { join } from "node:path"
import {
  ChangeFailed,
  EditRejected,
  GenreRejected,
  type Genres,
  MAX_TAG_LENGTH,
  ORIGINS,
  type Source,
  type TagEdits,
} from "@muse/contract"
import { Document, isMap, parseDocument } from "yaml"

import { MuseFs } from "./fs.ts"
import { cleanValue, type Said } from "./origins.ts"
import { toVaultPath, type Vault } from "./vault.ts"

export const NO_GENRES: Genres = { genres: [], beatport: {} }

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** The user's own spelling of a genre of theirs. */
export const ownGenre = (book: Genres, value: string | null | undefined): string | null => {
  const clean = cleanValue(value)
  return (clean && book.genres.find((genre) => same(genre, clean))) ?? null
}

/** The user's genre a value stands for: one of theirs, or a Beatport genre mapped to one. */
export const genreFor = (book: Genres, value: string | null | undefined): string | null => {
  const clean = cleanValue(value)
  if (!clean) return null
  return ownGenre(book, clean) ?? (Object.hasOwn(book.beatport, clean) ? ownGenre(book, book.beatport[clean]) : null)
}

/**
 * What each Origin says, with only the user's genres in it (#65). A genre of the user's own that is no longer on
 * their list is as good as no edit. Also the Beatport genre that isn't mapped yet: Beatport's, or a Beatport
 * purchase's own.
 */
export const withOwnGenres = (
  said: Said,
  book: Genres,
  source: Source,
): { readonly said: Said; readonly unmapped: string | null } => {
  const next: Said = {}
  for (const origin of ORIGINS) {
    const tags = said[origin]
    if (!tags) continue
    if (!("genres" in tags)) {
      next[origin] = tags
      continue
    }
    const { genres, ...rest } = tags
    const own = origin === "You" ? (genres === null ? null : ownGenre(book, genres)) : genreFor(book, genres)
    next[origin] = origin === "You" && genres !== null && own === null ? rest : { ...rest, genres: own }
  }
  const fromBeatport =
    cleanValue(said.Beatport?.genres) ?? (source === "Beatport" ? cleanValue(said.File?.genres) : null)
  return { said: next, unmapped: fromBeatport && !genreFor(book, fromBeatport) ? fromBeatport : null }
}

/** What the user typed, with a genre in their own spelling. Refused when it isn't one of theirs. */
export const ownGenreEdits = (path: string, edits: TagEdits, book: Genres) =>
  Effect.gen(function* () {
    if (!edits.genres) return edits
    const genre = ownGenre(book, edits.genres)
    if (!genre) return yield* new EditRejected({ path, field: "genres", reason: "not a genre of yours" })
    return { ...edits, genres: genre }
  })

/** One line each, in the order given, without one that differs from an earlier one only in case. */
const cleanList = (typed: readonly string[]) =>
  Effect.gen(function* () {
    const genres: string[] = []
    for (const text of typed) {
      const genre = text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim()
      if (!genre) continue
      if (genre.length > MAX_TAG_LENGTH) return yield* new GenreRejected({ genre, reason: "too long" })
      if (!genres.some((other) => same(other, genre))) genres.push(genre)
    }
    return genres
  })

const strings = (node: unknown): readonly string[] =>
  Array.isArray(node) ? node.filter((item): item is string => typeof item === "string") : []

/** What the file says. One that can't be read is as good as none. */
const bookOf = (document: Document): Genres => {
  const said = document.toJS() as { genres?: unknown; beatport?: unknown } | null
  const genres = strings(said?.genres).flatMap((genre) => cleanValue(genre) ?? [])
  const mapped = said?.beatport
  const beatport: Record<string, string> = {}
  if (mapped && typeof mapped === "object" && !Array.isArray(mapped)) {
    for (const [from, to] of Object.entries(mapped)) {
      const own = typeof to === "string" ? genres.find((genre) => same(genre, to)) : undefined
      if (own && cleanValue(from)) beatport[cleanValue(from)!] = own
    }
  }
  return { genres, beatport }
}

const documentOf = (text: string): Document => {
  const document = parseDocument(text)
  return document.errors.length > 0 || (document.contents && !isMap(document.contents)) ? new Document({}) : document
}

/**
 * The user's genres and how Beatport's map to them, in `.muse/genres.yaml` so that every Mac has them (#65). Read
 * when the rooms open; only the Writer changes them. Anything else in the file is kept.
 */
export const openGenres = (vault: Vault) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const path = join(vault.museDir, "genres.yaml")
    const read = Effect.flatMap(fs.exists(path), (exists) => (exists ? fs.readText(path) : Effect.succeed(""))).pipe(
      Effect.tapError((error) => Effect.logWarning("Genres", error)),
      Effect.catch(() => Effect.succeed("")),
      Effect.map(documentOf),
    )
    const book = yield* SubscriptionRef.make(bookOf(yield* read))
    // Each change starts from the one before it, so none is lost.
    const oneAtATime = yield* Semaphore.make(1)

    const save = Effect.fnUntraced(function* (next: Genres) {
      const document = yield* read
      document.set("genres", document.createNode([...next.genres]))
      document.set("beatport", document.createNode({ ...next.beatport }))
      yield* fs
        .writeAtomic(path, String(document))
        .pipe(Effect.mapError((error) => new ChangeFailed({ path: toVaultPath(vault, path), reason: error.cause })))
      yield* SubscriptionRef.set(book, next)
    })

    const setGenres = (typed: readonly string[]) =>
      oneAtATime.withPermits(1)(
        Effect.gen(function* () {
          const genres = yield* cleanList(typed)
          const { beatport } = yield* SubscriptionRef.get(book)
          const kept = Object.entries(beatport).flatMap(([from, to]) => {
            const own = genres.find((genre) => same(genre, to))
            return own ? [[from, own] as const] : []
          })
          yield* save({ genres, beatport: Object.fromEntries(kept) })
        }),
      )

    /** With `add`, a genre not on the list yet goes on it in the same change. */
    const mapGenre = (from: string, to: string | null, add = false) =>
      oneAtATime.withPermits(1)(
        Effect.gen(function* () {
          const now = yield* SubscriptionRef.get(book)
          const key = cleanValue(from)
          if (!key) return
          const { [key]: _, ...rest } = now.beatport
          if (to === null) return yield* save({ ...now, beatport: rest })
          const added = add && !ownGenre(now, to) ? [...now.genres, ...(yield* cleanList([to]))] : now.genres
          const own = ownGenre({ ...now, genres: added }, to)
          if (!own) return yield* new GenreRejected({ genre: to, reason: "not a genre of yours" })
          yield* save({ genres: added, beatport: { ...rest, [key]: own } })
        }),
      )

    return { book, setGenres, mapGenre }
  })

export type GenreBook = Effect.Success<ReturnType<typeof openGenres>>
