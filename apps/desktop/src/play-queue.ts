/** Pure play-queue model. One track plays; Next up is user inserts plus the list remainder. */

export type RepeatMode = "off" | "all" | "one"

export type PlayQueue = {
  current: string | null
  /** Play Next inserts. Always ahead of the list remainder. */
  ahead: string[]
  /** List remainder after current. Shuffle rebuilds only this. */
  next: string[]
  /** Add to Queue appends. Always after the list remainder. */
  queued: string[]
  /** Playable list order when the user started playback (sort/search). Used to wrap on Repeat All. */
  context: string[]
  history: string[]
  shuffle: boolean
  repeat: RepeatMode
  seed: number
}

export const HISTORY_MAX = 64
export const END_EPS_SECS = 0.08
export const PREV_RESTART_SECS = 3

export const emptyQueue = (seed = 1): PlayQueue => ({
  current: null,
  ahead: [],
  next: [],
  queued: [],
  context: [],
  history: [],
  shuffle: false,
  repeat: "off",
  seed,
})

export type QueueSnapshot = {
  current: string | null
  ahead: string[]
  next: string[]
  queued: string[]
  context: string[]
  history: string[]
  shuffle: boolean
  repeat: RepeatMode
  seed: number
}

export const snapshotQueue = (queue: PlayQueue): QueueSnapshot => ({
  current: queue.current,
  ahead: [...queue.ahead],
  next: [...queue.next],
  queued: [...queue.queued],
  context: [...queue.context],
  history: [...queue.history],
  shuffle: queue.shuffle,
  repeat: queue.repeat,
  seed: queue.seed,
})

export type QueuePersist = {
  current?: string | null
  ahead?: string[] | null
  next?: string[] | null
  queued?: string[] | null
  context?: string[] | null
  history?: string[] | null
  shuffle?: boolean | null
  repeat?: RepeatMode | string | null
  seed?: number | null
}

const asPaths = (value: string[] | null | undefined): string[] => (Array.isArray(value) ? value : [])

export const restoreQueue = (
  snap: QueuePersist | Partial<QueueSnapshot> | null | undefined,
  playable: (path: string) => boolean,
): PlayQueue => {
  if (!snap) return emptyQueue()
  const repeat: RepeatMode = snap.repeat === "all" || snap.repeat === "one" ? snap.repeat : "off"
  const seed = snap.seed
  return pruneQueue(
    {
      current: snap.current ?? null,
      ahead: asPaths(snap.ahead),
      next: asPaths(snap.next),
      queued: asPaths(snap.queued),
      context: asPaths(snap.context),
      history: asPaths(snap.history),
      shuffle: Boolean(snap.shuffle),
      repeat,
      seed: typeof seed === "number" && Number.isFinite(seed) ? seed : 1,
    },
    playable,
  )
}

/** Deterministic 32-bit PRNG (Mulberry32). */
export const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const shufflePaths = (paths: readonly string[], seed: number): string[] => {
  const next = [...paths]
  const rand = mulberry32(seed)
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1))
    const tmp = next[i]!
    next[i] = next[j]!
    next[j] = tmp
  }
  return next
}

export const remainderAfter = (
  context: readonly string[],
  current: string | null,
  shuffle: boolean,
  seed: number,
): string[] => {
  if (!current) return shuffle ? shufflePaths(context, seed) : [...context]
  const rest = context.filter((path) => path !== current)
  if (shuffle) return shufflePaths(rest, seed)
  const index = context.indexOf(current)
  if (index < 0) return rest
  return [...context.slice(index + 1)]
}

const pushHistory = (history: string[], path: string | null): string[] => {
  if (!path) return history
  const next = [...history, path]
  return next.length > HISTORY_MAX ? next.slice(next.length - HISTORY_MAX) : next
}

const replacePath = (paths: readonly string[], from: string, to: string): string[] =>
  paths.map((path) => (path === from ? to : path))

export const upcoming = (queue: PlayQueue): string[] => [...queue.ahead, ...queue.next, ...queue.queued]

const splitUpcoming = (queue: PlayQueue, paths: string[], aheadLen: number, nextLen: number): PlayQueue => ({
  ...queue,
  ahead: paths.slice(0, Math.max(0, aheadLen)),
  next: paths.slice(Math.max(0, aheadLen), Math.max(0, aheadLen) + Math.max(0, nextLen)),
  queued: paths.slice(Math.max(0, aheadLen) + Math.max(0, nextLen)),
})

export const pruneQueue = (queue: PlayQueue, playable: (path: string) => boolean): PlayQueue => {
  const keep = (path: string) => playable(path)
  const current = queue.current && keep(queue.current) ? queue.current : null
  const ahead = queue.ahead.filter(keep)
  const next = queue.next.filter(keep)
  const queued = queue.queued.filter(keep)
  const context = queue.context.filter(keep)
  const history = queue.history.filter(keep)
  if (
    current === queue.current &&
    ahead.length === queue.ahead.length &&
    next.length === queue.next.length &&
    queued.length === queue.queued.length &&
    context.length === queue.context.length &&
    history.length === queue.history.length
  ) {
    return queue
  }
  return { ...queue, current, ahead, next, queued, context, history }
}

export const playFromList = (queue: PlayQueue, path: string, context: readonly string[]): PlayQueue => {
  const list = [...context]
  return {
    ...queue,
    current: path,
    context: list,
    ahead: [],
    queued: [],
    next: remainderAfter(list, path, queue.shuffle, queue.seed),
    history: [],
  }
}

export const queuePlayNext = (queue: PlayQueue, paths: readonly string[]): PlayQueue => {
  if (paths.length === 0) return queue
  if (!queue.current) {
    const [first, ...rest] = paths
    return {
      ...queue,
      current: first ?? null,
      ahead: [...rest, ...queue.ahead],
    }
  }
  return { ...queue, ahead: [...paths, ...queue.ahead] }
}

export const queueAdd = (queue: PlayQueue, paths: readonly string[]): PlayQueue => {
  if (paths.length === 0) return queue
  return { ...queue, queued: [...queue.queued, ...paths] }
}

export type QueueStep = {
  queue: PlayQueue
  play: string | null
  ended: boolean
}

export type AdvanceOpts = {
  /** User Next. Skip Repeat One so the same track is not replayed. */
  manual?: boolean
}

const firstPlayable = (paths: readonly string[], playable: (path: string) => boolean): { path: string; rest: string[] } | null => {
  for (let i = 0; i < paths.length; i += 1) {
    const path = paths[i]!
    if (playable(path)) return { path, rest: paths.slice(i + 1) }
  }
  return null
}

const takeFromZone = (
  clean: PlayQueue,
  zone: "ahead" | "next" | "queued",
  playable: (path: string) => boolean,
): QueueStep | null => {
  const pick = firstPlayable(clean[zone], playable)
  if (!pick) return null
  return {
    queue: {
      ...clean,
      current: pick.path,
      [zone]: pick.rest,
      history: pushHistory(clean.history, clean.current),
    },
    play: pick.path,
    ended: false,
  }
}

export const advanceQueue = (
  queue: PlayQueue,
  playable: (path: string) => boolean,
  opts?: AdvanceOpts,
): QueueStep => {
  const clean = pruneQueue(queue, playable)
  if (!opts?.manual && clean.repeat === "one" && clean.current && playable(clean.current)) {
    return { queue: clean, play: clean.current, ended: false }
  }
  const fromAhead = takeFromZone(clean, "ahead", playable)
  if (fromAhead) return fromAhead
  const fromNext = takeFromZone(clean, "next", playable)
  if (fromNext) return fromNext
  const fromQueued = takeFromZone(clean, "queued", playable)
  if (fromQueued) return fromQueued
  if (clean.repeat === "all" && clean.context.length > 0) {
    const wrapped = remainderAfter(clean.context, null, clean.shuffle, clean.seed + 1)
    const pick = firstPlayable(
      wrapped.filter((path) => path !== clean.current || clean.context.length === 1),
      playable,
    )
    if (pick) {
      return {
        queue: {
          ...clean,
          current: pick.path,
          ahead: [],
          next: pick.rest,
          queued: [],
          seed: clean.shuffle ? clean.seed + 1 : clean.seed,
          history: pushHistory(clean.history, clean.current),
        },
        play: pick.path,
        ended: false,
      }
    }
  }
  return { queue: { ...clean, ahead: [], next: [], queued: [] }, play: null, ended: true }
}

export const retreatQueue = (
  queue: PlayQueue,
  playable: (path: string) => boolean,
  positionSecs = 0,
): QueueStep => {
  const clean = pruneQueue(queue, playable)
  if (clean.current && playable(clean.current) && positionSecs > PREV_RESTART_SECS) {
    return { queue: clean, play: clean.current, ended: false }
  }
  for (let i = clean.history.length - 1; i >= 0; i -= 1) {
    const path = clean.history[i]!
    if (!playable(path)) continue
    const leftover = clean.history.slice(0, i)
    return {
      queue: {
        ...clean,
        current: path,
        ahead: clean.current ? [clean.current, ...clean.ahead] : clean.ahead,
        history: leftover,
      },
      play: path,
      ended: false,
    }
  }
  if (clean.current && clean.context.length > 0) {
    const index = clean.context.indexOf(clean.current)
    const prev = index > 0 ? clean.context[index - 1] : clean.repeat === "all" ? clean.context[clean.context.length - 1] : null
    if (prev && playable(prev) && prev !== clean.current) {
      return {
        queue: {
          ...clean,
          current: prev,
          ahead: clean.current ? [clean.current, ...clean.ahead] : clean.ahead,
        },
        play: prev,
        ended: false,
      }
    }
  }
  return { queue: clean, play: clean.current, ended: false }
}

export const jumpQueued = (queue: PlayQueue, index: number): QueueStep => {
  const paths = upcoming(queue)
  const path = paths[index]
  if (!path) return { queue, play: queue.current, ended: false }
  const leftover = paths.slice(index + 1)
  let aheadLen = queue.ahead.length
  let nextLen = queue.next.length
  if (index < aheadLen) {
    aheadLen = aheadLen - index - 1
  } else if (index < aheadLen + nextLen) {
    nextLen = aheadLen + nextLen - index - 1
    aheadLen = 0
  } else {
    aheadLen = 0
    nextLen = 0
  }
  return {
    queue: {
      ...splitUpcoming(queue, leftover, aheadLen, nextLen),
      current: path,
      history: pushHistory(queue.history, queue.current),
    },
    play: path,
    ended: false,
  }
}

export const removeQueued = (queue: PlayQueue, index: number): PlayQueue => {
  const paths = upcoming(queue)
  if (index < 0 || index >= paths.length) return queue
  const leftover = paths.filter((_, i) => i !== index)
  let aheadLen = queue.ahead.length
  let nextLen = queue.next.length
  if (index < aheadLen) aheadLen -= 1
  else if (index < aheadLen + nextLen) nextLen -= 1
  return splitUpcoming(queue, leftover, aheadLen, nextLen)
}

export const moveQueued = (queue: PlayQueue, index: number, delta: number): PlayQueue => {
  const dest = index + delta
  const paths = upcoming(queue)
  if (index < 0 || index >= paths.length || dest < 0 || dest >= paths.length) return queue
  const next = [...paths]
  const [item] = next.splice(index, 1)
  if (item == null) return queue
  next.splice(dest, 0, item)
  return splitUpcoming(queue, next, queue.ahead.length, queue.next.length)
}

export const clearQueued = (queue: PlayQueue): PlayQueue => ({ ...queue, ahead: [], next: [], queued: [] })

export const setShuffle = (queue: PlayQueue, shuffle: boolean): PlayQueue => {
  if (queue.shuffle === shuffle) return queue
  const seed = shuffle ? queue.seed + 1 : queue.seed
  return {
    ...queue,
    shuffle,
    seed,
    next: remainderAfter(queue.context, queue.current, shuffle, seed),
  }
}

export const cycleRepeat = (queue: PlayQueue): PlayQueue => ({
  ...queue,
  repeat: queue.repeat === "off" ? "all" : queue.repeat === "all" ? "one" : "off",
})

export const retargetQueue = (queue: PlayQueue, from: string, to: string): PlayQueue => {
  if (from === to) return queue
  return {
    ...queue,
    current: queue.current === from ? to : queue.current,
    ahead: replacePath(queue.ahead, from, to),
    next: replacePath(queue.next, from, to),
    queued: replacePath(queue.queued, from, to),
    context: replacePath(queue.context, from, to),
    history: replacePath(queue.history, from, to),
  }
}

export const dropQueuePath = (queue: PlayQueue, path: string): PlayQueue =>
  pruneQueue(queue, (entry) => entry !== path)

export type EndSnap = {
  path?: string | null
  playing: boolean
  /** Engine-reported EOF / duration reached. Survives unknown advertised duration. */
  ended?: boolean
  positionSecs: number
  durationSecs: number
}

/** Natural end — not a user pause. Pause leaves position short of duration. */
export const trackEnded = (prev: EndSnap, next: EndSnap): boolean => {
  if (!next.path) return false
  if (next.ended && !prev.ended && prev.playing && prev.path === next.path) return true
  if (next.playing) return false
  if (!prev.playing || prev.path !== next.path) return false
  const duration = next.durationSecs
  if (!Number.isFinite(duration) || duration <= 0) return false
  return next.positionSecs >= duration - END_EPS_SECS
}

export const repeatLabel = (repeat: RepeatMode): string =>
  repeat === "one" ? "Repeat one" : repeat === "all" ? "Repeat all" : "Repeat off"
