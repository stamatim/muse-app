/** A vault with Keepers in it, for the tests about Works. */
import { Effect } from "effect"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { expect } from "@effect/vitest"
import type { InboxState } from "@muse/contract"

import type { Harness } from "./harness.ts"
import { picture } from "./pictures.ts"

export type Options = { readonly freq?: number; readonly title?: string; readonly cover?: number | null }

/** Puts a file in any room. The fake native module keys tags by audio, so every copy has the same ones. */
export const put = (muse: Harness, path: string, { freq = 440, title = "Oxbow", cover = 800 }: Options = {}) =>
  Effect.gen(function* () {
    muse.place(path, { freq })
    yield* muse.engine.writeTags(muse.abs(path), { title, artist: "Noor Hask", hasCover: false })
    if (cover) yield* muse.engine.writeCover(muse.abs(path), "image/jpeg", yield* picture("jpeg", cover, cover))
    muse.emit(path)
  })

export const files = (muse: Harness): string[] =>
  ["Inbox", "Library", "Cold storage"]
    .flatMap((room) =>
      readdirSync(muse.abs(room), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(muse.vault.length + 1)),
    )
    .sort()

/** Lets time pass until something is so. */
export const until = <E>(muse: Harness, what: string, check: Effect.Effect<boolean, E>) =>
  Effect.gen(function* () {
    for (let turn = 0; turn < 150; turn++) {
      if (yield* check) return
      yield* muse.pass(500)
    }
    throw new Error(`Never happened: ${what}. Files: ${files(muse).join(", ")}`)
  })

export const filesBecome = (muse: Harness, expected: readonly string[]) =>
  until(
    muse,
    expected.join(", "),
    Effect.sync(() => JSON.stringify(files(muse)) === JSON.stringify([...expected].sort())),
  ).pipe(
    // Whatever Muse does, it has finished doing it.
    Effect.andThen(muse.pass(1_000)),
  )

export const staysSo = (muse: Harness, expected: readonly string[]) =>
  Effect.gen(function* () {
    for (let turn = 0; turn < 12; turn++) yield* muse.pass(500)
    expect(files(muse)).toEqual([...expected].sort())
  })

export const seen = (
  muse: Harness,
  path: string,
  check: (track: InboxState["tracks"][number]) => boolean = () => true,
) =>
  muse
    .inboxWhen((s) => s.tracks.some((t) => t.path === path && t.state === "read" && check(t)))
    .pipe(Effect.map((s) => s.tracks.find((t) => t.path === path)!))

export const libraryRead = (muse: Harness) => muse.inboxWhen((s) => s.libraryLeft === 0)

export const KEEPER = "Library/Noor Hask - Oxbow.mp3"
export const BETTER = "Library/Noor Hask - Oxbow.aiff"

/** A vault with one Keeper in it. */
export const withKeeper = (muse: Harness, path = KEEPER, options?: Options) =>
  Effect.gen(function* () {
    yield* put(muse, path, options)
    yield* muse.open
    yield* libraryRead(muse)
  })
