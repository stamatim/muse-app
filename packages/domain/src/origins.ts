import {
  EditRejected,
  MAX_TAG_LENGTH,
  type Origin,
  ORIGINS,
  TAG_FIELDS,
  type TagEdits,
  type TagField,
  type TagValue,
  type TrackTags,
} from "@muse/contract"
import { Effect } from "effect"

export type Origins = Readonly<Record<TagField, Origin | null>>

export const fieldsOf = (tags: TagEdits): readonly TagField[] => TAG_FIELDS.filter((field) => field in tags)

/** What each Origin says about a track. */
export type Said = Partial<Record<Origin, TagEdits>>

const says = (tags: TagEdits | undefined, field: TagField): string | null =>
  (tags?.[field]?.trim() && tags[field]) || null

/** The first Origin after the user's own with a value. */
export const originWithoutYou = (from: Said, field: TagField): Origin | null =>
  ORIGINS.find((origin) => origin !== "You" && says(from[origin], field)) ?? null

/** The tags that count: for each field the first Origin with a value. A field the user cleared stays empty. */
export const mergeTags = (
  from: Said,
): {
  readonly tags: TrackTags
  readonly origins: Origins
  readonly others: Readonly<Record<TagField, readonly TagValue[]>>
} => {
  const merged = TAG_FIELDS.map((field) => {
    const origin = from.You && field in from.You ? ("You" as const) : originWithoutYou(from, field)
    const value = (origin && from[origin]?.[field]) ?? null
    const others = ORIGINS.flatMap((other) => {
      const said = says(from[other], field)
      return said && said !== value ? [{ origin: other, value: said }] : []
    })
    return { field, origin, value, others }
  })
  return {
    tags: Object.fromEntries(merged.map(({ field, value }) => [field, value])) as TrackTags,
    origins: Object.fromEntries(merged.map(({ field, origin }) => [field, origin])) as Origins,
    others: Object.fromEntries(merged.map(({ field, others }) => [field, others])) as Record<TagField, TagValue[]>,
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

/** A date an ID3 tag can hold. Any other makes the whole tag unreadable. */
export const isDate = (text: string): boolean => {
  if (!/^\d{4}(-\d\d(-\d\d)?)?$/.test(text)) return false
  const [year, month = 1, day = 1] = text.split("-").map(Number)
  const date = new Date(Date.UTC(2000, month - 1, day))
  date.setUTCFullYear(year!)
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** One line, without spaces around it. Null for nothing, or for more than any tag holds. */
export const cleanValue = (text: string | null | undefined): string | null => {
  const value = oneLine(text)
  return value && value.length <= MAX_TAG_LENGTH ? value : null
}

const oneLine = (text: string | null | undefined): string | null =>
  text?.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim() || null

/** What is kept of what was typed: one line, without spaces around it. */
export const cleanEdits = (path: string, edits: TagEdits): Effect.Effect<TagEdits, EditRejected> =>
  Effect.gen(function* () {
    const clean: Partial<Record<TagField, string | null>> = {}
    for (const field of fieldsOf(edits)) {
      const value = oneLine(edits[field])
      if (value && value.length > MAX_TAG_LENGTH) return yield* new EditRejected({ path, field, reason: "too long" })
      if (value && field === "date" && !isDate(value)) {
        return yield* new EditRejected({ path, field, reason: "not a date" })
      }
      clean[field] = value
    }
    return clean
  })
