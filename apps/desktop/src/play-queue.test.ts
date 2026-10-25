import { describe, expect, test } from "bun:test"

import {
  advanceQueue,
  clearQueued,
  cycleRepeat,
  dropQueuePath,
  emptyQueue,
  jumpQueued,
  moveQueued,
  playFromList,
  pruneQueue,
  queueAdd,
  queuePlayNext,
  remainderAfter,
  removeQueued,
  PREV_RESTART_SECS,
  restoreQueue,
  retargetQueue,
  retreatQueue,
  setShuffle,
  shufflePaths,
  snapshotQueue,
  trackEnded,
  upcoming,
} from "./play-queue.ts"

const yes = () => true
const only = (...ok: string[]) => (path: string) => ok.includes(path)

describe("play queue", () => {
  test("playing from a list queues the remainder in sort order", () => {
    const list = ["/a", "/b", "/c", "/d"]
    const started = playFromList(emptyQueue(), "/b", list)
    expect(started.current).toBe("/b")
    expect(started.context).toEqual(list)
    expect(upcoming(started)).toEqual(["/c", "/d"])
  })

  test("Play Next inserts ahead of Add to Queue", () => {
    let queue = playFromList(emptyQueue(), "/a", ["/a", "/b"])
    queue = queueAdd(queue, ["/z"])
    queue = queuePlayNext(queue, ["/x", "/y"])
    expect(upcoming(queue)).toEqual(["/x", "/y", "/b", "/z"])
  })

  test("Play Next with nothing current starts the first path", () => {
    const started = queuePlayNext(emptyQueue(), ["/a", "/b"])
    expect(started.current).toBe("/a")
    expect(upcoming(started)).toEqual(["/b"])
  })

  test("advance walks next, then stops at the end when repeat is off", () => {
    let queue = playFromList(emptyQueue(), "/a", ["/a", "/b", "/c"])
    const mid = advanceQueue(queue, yes)
    expect(mid.play).toBe("/b")
    expect(mid.ended).toBe(false)
    const last = advanceQueue(mid.queue, yes)
    expect(last.play).toBe("/c")
    const done = advanceQueue(last.queue, yes)
    expect(done.play).toBeNull()
    expect(done.ended).toBe(true)
    expect(done.queue.current).toBe("/c")
  })

  test("repeat one replays the current path", () => {
    let queue = playFromList(emptyQueue(), "/a", ["/a", "/b"])
    queue = cycleRepeat(cycleRepeat(queue))
    expect(queue.repeat).toBe("one")
    const step = advanceQueue(queue, yes)
    expect(step.play).toBe("/a")
    expect(step.queue.next).toEqual(["/b"])
  })

  test("manual next skips repeat one", () => {
    let queue = playFromList(emptyQueue(), "/a", ["/a", "/b", "/c"])
    queue = cycleRepeat(cycleRepeat(queue))
    expect(queue.repeat).toBe("one")
    const step = advanceQueue(queue, yes, { manual: true })
    expect(step.play).toBe("/b")
    expect(step.queue.current).toBe("/b")
    expect(upcoming(step.queue)).toEqual(["/c"])
    const again = advanceQueue(step.queue, yes)
    expect(again.play).toBe("/b")
  })

  test("repeat all wraps and reshuffles when shuffle is on", () => {
    let queue = playFromList({ ...emptyQueue(7), shuffle: true }, "/a", ["/a", "/b", "/c"])
    queue = { ...queue, repeat: "all", next: [] }
    const wrap = advanceQueue(queue, yes)
    expect(wrap.ended).toBe(false)
    expect(wrap.play).toBeTruthy()
    expect(["/a", "/b", "/c"]).toContain(wrap.play as string)
  })

  test("shuffle remainder is deterministic for a seed", () => {
    const a = remainderAfter(["/a", "/b", "/c", "/d"], "/a", true, 42)
    const b = remainderAfter(["/a", "/b", "/c", "/d"], "/a", true, 42)
    const c = remainderAfter(["/a", "/b", "/c", "/d"], "/a", true, 43)
    expect(a).toEqual(b)
    expect(a).not.toEqual(["/b", "/c", "/d"])
    expect(a.sort()).toEqual(["/b", "/c", "/d"])
    expect(c).not.toEqual(a)
    expect(shufflePaths(["/a", "/b"], 1)).toHaveLength(2)
  })

  test("turning shuffle on rebuilds next from the leftover context", () => {
    const list = playFromList(emptyQueue(3), "/a", ["/a", "/b", "/c", "/d"])
    const shuffled = setShuffle(list, true)
    expect(shuffled.shuffle).toBe(true)
    expect(shuffled.next).toHaveLength(3)
    expect(shuffled.next.includes("/a")).toBe(false)
    expect(setShuffle(shuffled, false).next).toEqual(["/b", "/c", "/d"])
  })

  test("shuffle keeps Play Next and Add to Queue items", () => {
    let queue = playFromList(emptyQueue(3), "/a", ["/a", "/b", "/c", "/d"])
    queue = queueAdd(queue, ["/z"])
    queue = queuePlayNext(queue, ["/x"])
    expect(upcoming(queue)).toEqual(["/x", "/b", "/c", "/d", "/z"])
    const shuffled = setShuffle(queue, true)
    expect(upcoming(shuffled)[0]).toBe("/x")
    expect(upcoming(shuffled).at(-1)).toBe("/z")
    expect(upcoming(shuffled).slice(1, -1).sort()).toEqual(["/b", "/c", "/d"])
    expect(upcoming(shuffled)).not.toContain("/a")
    expect(setShuffle(shuffled, false)).toMatchObject({
      ahead: ["/x"],
      next: ["/b", "/c", "/d"],
      queued: ["/z"],
    })
  })

  test("jumping an upcoming row plays it and drops the ones before it", () => {
    const queue = playFromList(emptyQueue(), "/a", ["/a", "/b", "/c", "/d"])
    const jump = jumpQueued(queue, 1)
    expect(jump.play).toBe("/c")
    expect(jump.queue.next).toEqual(["/d"])
    expect(jump.queue.history).toEqual(["/a"])
  })

  test("remove and reorder only touch the upcoming list", () => {
    let queue = playFromList(emptyQueue(), "/a", ["/a", "/b", "/c", "/d"])
    queue = moveQueued(queue, 2, -2)
    expect(upcoming(queue)).toEqual(["/d", "/b", "/c"])
    queue = removeQueued(queue, 1)
    expect(upcoming(queue)).toEqual(["/d", "/c"])
    expect(clearQueued(queue).next).toEqual([])
    expect(moveQueued(queue, 0, -1)).toEqual(queue)
  })

  test("previous walks history, then the list", () => {
    const started = playFromList(emptyQueue(), "/a", ["/a", "/b", "/c"])
    const mid = advanceQueue(started, yes)
    const back = retreatQueue(mid.queue, yes)
    expect(back.play).toBe("/a")
    expect(upcoming(back.queue)[0]).toBe("/b")
    const fromList = retreatQueue(playFromList(emptyQueue(), "/b", ["/a", "/b", "/c"]), yes)
    expect(fromList.play).toBe("/a")
  })

  test("previous restarts the current track after the restart threshold", () => {
    const queue = playFromList(emptyQueue(), "/b", ["/a", "/b", "/c"])
    const restart = retreatQueue(queue, yes, 3.1)
    expect(restart.play).toBe("/b")
    expect(restart.queue.current).toBe("/b")
    expect(upcoming(restart.queue)).toEqual(["/c"])
    expect(PREV_RESTART_SECS).toBe(3)
    expect(retreatQueue(queue, yes, 3).play).toBe("/a")
    expect(retreatQueue(queue, yes, 0).play).toBe("/a")
  })

  test("unplayable and missing paths are skipped, never selected", () => {
    let queue = playFromList(emptyQueue(), "/a", ["/a", "/gone", "/c"])
    const step = advanceQueue(queue, only("/a", "/c"))
    expect(step.play).toBe("/c")
    expect(step.queue.next).toEqual([])
    const pruned = pruneQueue(queue, only("/a"))
    expect(pruned.next).toEqual([])
    expect(dropQueuePath(queue, "/c").next).toEqual(["/gone"])
  })

  test("restore prunes dead paths and clamps repeat", () => {
    const restored = restoreQueue(
      {
        current: "/dead",
        next: ["/a", "/dead"],
        context: ["/a", "/dead"],
        history: ["/dead"],
        shuffle: true,
        repeat: "nope" as "off",
        seed: 9,
      },
      only("/a"),
    )
    expect(restored.current).toBeNull()
    expect(restored.next).toEqual(["/a"])
    expect(restored.repeat).toBe("off")
    expect(restoreQueue(null, yes)).toEqual(emptyQueue())
    expect(snapshotQueue(restored).seed).toBe(9)
  })

  test("retarget rewrites the current path and every list", () => {
    let queue = playFromList(emptyQueue(), "/old", ["/old", "/b"])
    queue = advanceQueue(queue, yes).queue
    queue = retargetQueue(queue, "/old", "/new")
    expect(queue.history).toEqual(["/new"])
    expect(queue.context[0]).toBe("/new")
    queue = retargetQueue(queue, "/b", "/b2")
    expect(queue.current).toBe("/b2")
  })

  test("trackEnded fires only on a playing → stopped-at-duration edge", () => {
    const playing = { path: "/a", playing: true, positionSecs: 10, durationSecs: 12 }
    const ended = { path: "/a", playing: false, positionSecs: 12, durationSecs: 12 }
    const paused = { path: "/a", playing: false, positionSecs: 4, durationSecs: 12 }
    expect(trackEnded(playing, ended)).toBe(true)
    expect(trackEnded(playing, paused)).toBe(false)
    expect(trackEnded(ended, ended)).toBe(false)
    expect(trackEnded(playing, { ...ended, path: "/b" })).toBe(false)
    expect(trackEnded(playing, { ...playing, positionSecs: 12 })).toBe(false)
    const unknown = { path: "/a", playing: false, ended: true, positionSecs: 8, durationSecs: 0 }
    expect(trackEnded({ ...playing, durationSecs: 0 }, unknown)).toBe(true)
    expect(trackEnded(unknown, unknown)).toBe(false)
  })
})
