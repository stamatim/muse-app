import {
  EditRejected,
  type Origin,
  ORIGINS,
  TAG_FIELDS,
  type TagEdits,
  type TagField,
  type TrackTags,
} from "@muse/contract"
import { Effect } from "effect"

export type Origins = Readonly<Record<TagField, Origin | null>>

export const fieldsOf = (tags: TagEdits): readonly TagField[] => TAG_FIELDS.filter((field) => field in tags)

/** The tags that count: for each field the first Origin with a value. A field the user cleared stays empty. */
export const mergeTags = (
  from: Partial<Record<Origin, TagEdits>>,
): { readonly tags: TrackTags; readonly origins: Origins } => {
  const merged = TAG_FIELDS.map((field) => {
    const origin = ORIGINS.find((origin) => {
      const tags = from[origin]
      return tags && field in tags && (origin === "You" || Boolean(tags[field]?.trim()))
    })
    return { field, origin: origin ?? null, value: (origin && from[origin]?.[field]) ?? null }
  })
  return {
    tags: Object.fromEntries(merged.map(({ field, value }) => [field, value])) as TrackTags,
    origins: Object.fromEntries(merged.map(({ field, origin }) => [field, origin])) as Origins,
  }
}

/** The fields of `tags` that `edits` has too. */
export const pickTags = (tags: TagEdits, edits: TagEdits): TagEdits =>
  Object.fromEntries(fieldsOf(edits).flatMap((field) => (field in tags ? [[field, tags[field] ?? null]] : [])))

/** What has to change in `tags` for it to have these values. */
export const changesTo = (tags: TagEdits, wanted: TagEdits): TagEdits =>
  Object.fromEntries(
    fieldsOf(wanted).flatMap((field) => (tags[field] === wanted[field] ? [] : [[field, wanted[field]]])),
  )

/** Whether `tags` has every one of these values. */
export const hasTags = (tags: TagEdits, wanted: TagEdits): boolean =>
  fieldsOf(wanted).every((field) => (tags[field] ?? null) === wanted[field])

/** Longer than any real tag. */
const MAX_LENGTH = 500

/** A date an ID3 tag can hold. Any other makes the whole tag unreadable. */
const isDate = (text: string): boolean => {
  if (!/^\d{4}(-\d\d(-\d\d)?)?$/.test(text)) return false
  const [year, month = 1, day = 1] = text.split("-").map(Number)
  const date = new Date(Date.UTC(2000, month - 1, day))
  date.setUTCFullYear(year!)
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** What is kept of what was typed: one line, without spaces around it. */
export const cleanEdits = (path: string, edits: TagEdits): Effect.Effect<TagEdits, EditRejected> =>
  Effect.gen(function* () {
    const clean: Partial<Record<TagField, string | null>> = {}
    for (const field of fieldsOf(edits)) {
      const value = edits[field]?.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim() || null
      if (value && value.length > MAX_LENGTH) return yield* new EditRejected({ path, field, reason: "too long" })
      if (value && field === "date" && !isDate(value)) {
        return yield* new EditRejected({ path, field, reason: "not a date" })
      }
      clean[field] = value
    }
    return clean
  })
