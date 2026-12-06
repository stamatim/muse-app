/** Whether a WIP looks like a newer Version of another, from its artist and title alone (#70). */

type Named = { readonly artist: string | null | undefined; readonly title: string | null | undefined }

/** How alike two names must be, once their version notes are gone. Lets a typo through, not another word. */
const ALIKE = 0.8

/** What friends write in a title to tell their mixdowns apart. None of it names a different track. */
const VERSION_NOTE =
  /\b(?:v|ver|version|rev|revision|take|mixdown|bounce|master|mastered|unmastered|premaster|demo|draft|final|wip|idea|sketch|new|old|latest|\d+)\b/g

const plain = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")

/** `oxbow_v4` and `Oxbow (Final Mixdown 2)` are both `oxbow`. */
const titleOf = (title: string): string =>
  plain(title)
    .replace(/\b(v|ver|rev)(\d+)\b/g, "$1 $2")
    .replace(VERSION_NOTE, " ")
    .replace(/\s+/g, " ")
    .trim()

const artistOf = (artist: string): string => plain(artist).replace(/\s+/g, " ").trim()

const pairs = (text: string): string[] => {
  const squeezed = text.replaceAll(" ", "")
  return squeezed.length < 2 ? [squeezed] : [...squeezed].slice(1).map((char, i) => squeezed[i]! + char)
}

/** Dice's coefficient over letter pairs: 1 for the same text, 0 for nothing in common. */
const likeness = (a: string, b: string): number => {
  if (a === b) return 1
  const left = pairs(a)
  const right = pairs(b)
  let shared = 0
  const pool = [...right]
  for (const pair of left) {
    const at = pool.indexOf(pair)
    if (at === -1) continue
    shared += 1
    pool.splice(at, 1)
  }
  return (2 * shared) / (left.length + right.length)
}

/**
 * How likely `a` and `b` are Versions of one track: 0 when they aren't, up to 1 when artist and title agree once
 * version notes are left out. Different audio is assumed; that is for the caller to know.
 */
export const versionLikeness = (a: Named, b: Named): number => {
  const [artistA, artistB] = [artistOf(a.artist ?? ""), artistOf(b.artist ?? "")]
  const [titleA, titleB] = [titleOf(a.title ?? ""), titleOf(b.title ?? "")]
  if (!artistA || !artistB || !titleA || !titleB) return 0
  const artist = likeness(artistA, artistB)
  const title = likeness(titleA, titleB)
  return artist >= ALIKE && title >= ALIKE ? artist * title : 0
}
