/** Ordered-list selection: click, shift-range, cmd/ctrl-toggle, arrow move. */

export type Selection = {
  /** Range origin. Inspector follows this when it is still in `paths`. */
  anchor: string | null
  /** Keyboard / last-clicked path. */
  focus: string | null
  paths: string[]
}

export type ClickMods = {
  toggle: boolean
  range: boolean
}

export const emptySelection = (): Selection => ({ anchor: null, focus: null, paths: [] })

export const isSelected = (selection: Selection, path: string): boolean => selection.paths.includes(path)

export const sameSelection = (a: Selection, b: Selection): boolean =>
  a.anchor === b.anchor &&
  a.focus === b.focus &&
  a.paths.length === b.paths.length &&
  a.paths.every((path, index) => path === b.paths[index])

const rangePaths = (ordered: string[], from: string, to: string): string[] => {
  const a = ordered.indexOf(from)
  const b = ordered.indexOf(to)
  if (a < 0 || b < 0) return [to]
  return ordered.slice(Math.min(a, b), Math.max(a, b) + 1)
}

export const clickSelect = (ordered: string[], current: Selection, path: string, mods: ClickMods): Selection => {
  if (mods.range) {
    const origin = current.anchor && ordered.includes(current.anchor) ? current.anchor : path
    return { anchor: origin, focus: path, paths: rangePaths(ordered, origin, path) }
  }
  if (mods.toggle) {
    const has = current.paths.includes(path)
    const paths = has ? current.paths.filter((entry) => entry !== path) : [...current.paths, path]
    if (paths.length === 0) return emptySelection()
    const next = paths.includes(path) ? path : (paths[paths.length - 1] ?? path)
    return { anchor: next, focus: next, paths }
  }
  return { anchor: path, focus: path, paths: [path] }
}

const clampIndex = (ordered: string[], index: number): number =>
  Math.max(0, Math.min(ordered.length - 1, index))

export const moveSelect = (
  ordered: string[],
  current: Selection,
  delta: number,
  extend: boolean,
): Selection => {
  if (ordered.length === 0) return emptySelection()
  const from = current.focus ? ordered.indexOf(current.focus) : -1
  const next = ordered[clampIndex(ordered, from >= 0 ? from + delta : 0)]
  if (!next) return emptySelection()
  if (extend) {
    const origin = current.anchor && ordered.includes(current.anchor) ? current.anchor : next
    return { anchor: origin, focus: next, paths: rangePaths(ordered, origin, next) }
  }
  return { anchor: next, focus: next, paths: [next] }
}

export const moveToEdge = (
  ordered: string[],
  current: Selection,
  edge: "start" | "end",
  extend: boolean,
): Selection => {
  if (ordered.length === 0) return emptySelection()
  const target = edge === "start" ? ordered[0] : ordered[ordered.length - 1]
  if (!target) return emptySelection()
  if (extend) {
    const origin = current.anchor && ordered.includes(current.anchor) ? current.anchor : target
    return { anchor: origin, focus: target, paths: rangePaths(ordered, origin, target) }
  }
  return { anchor: target, focus: target, paths: [target] }
}

export const selectAll = (ordered: string[], current: Selection): Selection => {
  if (ordered.length === 0) return emptySelection()
  return {
    anchor: current.anchor && ordered.includes(current.anchor) ? current.anchor : ordered[0],
    focus: current.focus && ordered.includes(current.focus) ? current.focus : ordered[ordered.length - 1],
    paths: [...ordered],
  }
}

/** Drop paths that left the current room / search result. */
export const pruneSelection = (ordered: string[], current: Selection): Selection => {
  const allowed = new Set(ordered)
  const paths = current.paths.filter((path) => allowed.has(path))
  const focus = current.focus && allowed.has(current.focus) ? current.focus : (paths[0] ?? null)
  const anchor = current.anchor && allowed.has(current.anchor) ? current.anchor : focus
  return { anchor, focus, paths: focus && !paths.includes(focus) ? [focus, ...paths] : paths }
}

export const revealIndex = (index: number, start: number, windowSize: number): number => {
  if (index < start) return Math.max(0, index)
  if (index >= start + windowSize) return Math.max(0, index - windowSize + 1)
  return start
}

export const clickModsFromEvent = (event: {
  modifiers?: { shift?: boolean; cmd?: boolean; ctrl?: boolean } | null
}): ClickMods => ({
  toggle: Boolean(event.modifiers?.cmd || event.modifiers?.ctrl),
  range: Boolean(event.modifiers?.shift),
})
