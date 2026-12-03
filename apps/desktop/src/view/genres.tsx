import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import { type Genres, MAX_TAG_LENGTH } from "@muse/contract"

import { genresAtom, mapGenreAtom, setGenresAtom } from "./client.ts"
import { Button, inputClass, SectionTitle } from "./ui.tsx"
import { useIsWriter } from "./writer.tsx"
import { errorText } from "./words.ts"

/** Null until the domain has said. */
export const useGenres = (): Genres | null => {
  const genres = useAtomValue(genresAtom)
  return AsyncResult.isSuccess(genres) ? genres.value : null
}

const isMine = (genres: Genres, genre: string) =>
  genres.genres.some((mine) => mine.toLowerCase() === genre.trim().toLowerCase())

/** Each says whether it worked, and tells `onProblem` why when it didn't. */
export const useGenreActions = (onProblem: (text: string) => void) => {
  const setGenres = useAtomSet(setGenresAtom, { mode: "promiseExit" })
  const mapGenre = useAtomSet(mapGenreAtom, { mode: "promiseExit" })
  const genres = useGenres()
  const report = (exit: Exit.Exit<unknown, unknown>): boolean => {
    if (Exit.isSuccess(exit)) return true
    const error = Cause.squash(exit.cause) as { _tag?: string; reason?: unknown }
    onProblem(
      error?._tag === "ChangeFailed" ? `Muse couldn’t keep your genres. ${String(error.reason)}` : errorText(error),
    )
    return false
  }
  const save = async (next: readonly string[]) => report(await setGenres({ payload: { genres: next } }))
  const map = async (beatport: string, genre: string | null) => report(await mapGenre({ payload: { beatport, genre } }))
  return {
    add: (genre: string) => save([...(genres?.genres ?? []), genre]),
    remove: (genre: string) => save((genres?.genres ?? []).filter((mine) => mine !== genre)),
    map,
    /** Makes a Beatport genre one of the user's, and maps it to itself. */
    adopt: async (beatport: string) =>
      (genres && isMine(genres, beatport)) || (await save([...(genres?.genres ?? []), beatport]))
        ? map(beatport, beatport)
        : false,
  }
}

const selectClass = `${inputClass} pr-1`

/** One of the user's genres, or none yet. */
const GenreSelect = ({
  label,
  value,
  genres,
  disabled,
  onChange,
}: {
  label: string
  value: string | null
  genres: readonly string[]
  disabled: boolean
  onChange: (genre: string) => void
}) => (
  <select
    aria-label={label}
    value={value ?? ""}
    disabled={disabled}
    onChange={(event) => event.target.value && onChange(event.target.value)}
    className={selectClass}
  >
    {value === null && (
      <option value="" disabled>
        Choose a genre…
      </option>
    )}
    {genres.map((genre) => (
      <option key={genre} value={genre}>
        {genre}
      </option>
    ))}
  </select>
)

/**
 * In the inspector: a Beatport genre that isn't mapped yet (#65). Mapping it here maps it for every track, now and
 * later.
 */
export const GenreMapping = ({
  beatport,
  onProblem,
  onSettings,
}: {
  beatport: string
  onProblem: (text: string) => void
  onSettings: () => void
}) => {
  const genres = useGenres()
  const isWriter = useIsWriter()
  const actions = useGenreActions(onProblem)
  const [busy, setBusy] = useState(false)
  const run = async (change: Promise<boolean>) => {
    setBusy(true)
    await change
    setBusy(false)
  }
  if (!genres) return null
  const mine = genres.genres
  return (
    <section aria-label="Map Beatport’s genre" className="flex flex-col gap-2 rounded-lg bg-sunken px-3 py-2.5">
      <p className="text-body-sm">
        Beatport calls this <span className="font-medium select-text">{beatport}</span>.{" "}
        {mine.length > 0
          ? "Choose one of your genres for it. Muse uses that for every track Beatport calls this."
          : "You have no genres of your own yet, so it gets no genre."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {mine.length > 0 && (
          <GenreSelect
            label={`Your genre for ${beatport}`}
            value={null}
            genres={mine}
            disabled={!isWriter || busy}
            onChange={(genre) => void run(actions.map(beatport, genre))}
          />
        )}
        <Button size="sm" disabled={!isWriter || busy} onClick={() => void run(actions.adopt(beatport))}>
          Add “{beatport}” as a genre
        </Button>
        {mine.length === 0 && (
          <Button size="sm" variant="ghost" onClick={onSettings}>
            Settings
          </Button>
        )}
      </div>
    </section>
  )
}

/** The user's genres and how Beatport's map to them. */
export const Settings = ({ onProblem }: { onProblem: (text: string) => void }) => {
  const genres = useGenres()
  const isWriter = useIsWriter()
  const actions = useGenreActions(onProblem)
  const [typed, setTyped] = useState("")
  const [busy, setBusy] = useState(false)
  const run = async (change: Promise<boolean>) => {
    setBusy(true)
    const isDone = await change
    setBusy(false)
    return isDone
  }
  const mine = genres?.genres ?? []
  const mapped = Object.entries(genres?.beatport ?? {}).sort(([a], [b]) => a.localeCompare(b))
  const isTaken = genres !== null && typed.trim() !== "" && isMine(genres, typed)

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="electrobun-webkit-app-region-drag px-8 pt-6 pb-4">
        <h1 className="text-heading-lg">Settings</h1>
        <p className="text-fg-secondary">Kept in the vault, so every Mac has them.</p>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-8 pt-1 pb-24">
        <section aria-labelledby="genres-title" className="flex max-w-xl flex-col gap-3">
          <SectionTitle>
            <span id="genres-title">Your genres</span>
          </SectionTitle>
          <p className="text-body-sm text-fg-secondary">
            A track’s Genre is only ever one of these, so rekordbox never sees two spellings of one genre.
          </p>
          {mine.length > 0 && (
            <ul className="overflow-hidden rounded-2xl bg-card shadow-sm">
              {mine.map((genre) => (
                <li
                  key={genre}
                  className="flex min-h-11 items-center justify-between gap-3 border-b border-border-subtle px-4 py-1.5 last:border-b-0"
                >
                  <span className="min-w-0 break-words select-text">{genre}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!isWriter || busy}
                    onClick={() => void run(actions.remove(genre))}
                    aria-label={`Remove ${genre}`}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form
            aria-label="Add a genre"
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (!typed.trim() || isTaken) return
              void run(actions.add(typed)).then((isDone) => isDone && setTyped(""))
            }}
          >
            <input
              aria-label="New genre"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder="Melodic House & Techno"
              maxLength={MAX_TAG_LENGTH}
              disabled={!isWriter}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className={`${inputClass} flex-1`}
            />
            <Button type="submit" size="sm" disabled={!isWriter || busy || !typed.trim() || isTaken}>
              Add
            </Button>
          </form>
          {isTaken && <p className="text-caption text-fg-secondary">That’s on your list already.</p>}
        </section>

        <section aria-labelledby="beatport-genres-title" className="flex max-w-xl flex-col gap-3">
          <SectionTitle>
            <span id="beatport-genres-title">Beatport’s genres</span>
          </SectionTitle>
          <p className="text-body-sm text-fg-secondary">
            {mapped.length > 0
              ? "Each one becomes the genre of yours beside it, on every track it comes with."
              : "When a track comes with a Beatport genre you haven’t mapped yet, the inspector asks which of yours it is."}
          </p>
          {mapped.length > 0 && (
            <ul className="overflow-hidden rounded-2xl bg-card shadow-sm">
              {mapped.map(([beatport, genre]) => (
                <li
                  key={beatport}
                  className="grid min-h-11 grid-cols-[minmax(0,1fr)_minmax(0,12rem)_auto] items-center gap-3 border-b border-border-subtle px-4 py-1.5 last:border-b-0"
                >
                  <span className="min-w-0 break-words select-text">{beatport}</span>
                  <GenreSelect
                    label={`Your genre for ${beatport}`}
                    value={genre}
                    genres={mine}
                    disabled={!isWriter || busy}
                    onChange={(next) => void run(actions.map(beatport, next))}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!isWriter || busy}
                    onClick={() => void run(actions.map(beatport, null))}
                    aria-label={`Forget the mapping of ${beatport}`}
                  >
                    Forget
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}

/** For the tag form: one of the user's genres, or none. */
export const GenreField = ({ value, onChange }: { value: string; onChange: (genre: string) => void }) => {
  const genres = useGenres()
  const mine = genres?.genres ?? []
  // A value that is not on the list can only be one that is being taken off it.
  const options = value && !mine.includes(value) ? [value, ...mine] : mine
  return (
    <select aria-label="Genre" value={value} onChange={(event) => onChange(event.target.value)} className={selectClass}>
      <option value="">{mine.length > 0 ? "None" : "None: add genres in Settings"}</option>
      {options.map((genre) => (
        <option key={genre} value={genre}>
          {genre}
        </option>
      ))}
    </select>
  )
}
