import { describe, expect, test } from "bun:test"

import { createPlayback, type PlaybackEngine } from "./playback-session.ts"
import { advanceQueue, emptyQueue, playFromList, type PlayQueue } from "./play-queue.ts"

const yes = () => true

const fakeEngine = () => {
  const loads: { path: string; resolve: (value: unknown) => void; reject: (cause: unknown) => void }[] = []
  let path: string | undefined
  let playing = false
  const playCalls: string[] = []
  const engine: PlaybackEngine = {
    loadAsync: (next) =>
      new Promise((resolve, reject) => {
        loads.push({
          path: next,
          resolve: (value) => {
            path = next
            resolve(value)
          },
          reject,
        })
      }),
    play: () => {
      playing = true
      playCalls.push(path ?? "")
    },
    pause: () => {
      playing = false
    },
    stop: () => {
      playing = false
    },
    seek: () => {},
    snapshot: () => ({ path, playing }),
  }
  const take = (next: string) => {
    const index = loads.findIndex((load) => load.path === next)
    if (index < 0) throw new Error(`no pending load for ${next}`)
    return loads.splice(index, 1)[0]!
  }
  return {
    engine,
    playCalls,
    get path() {
      return path
    },
    get playing() {
      return playing
    },
    hasLoad: (next: string) => loads.some((load) => load.path === next),
    resolve: (next: string) => take(next).resolve({ path: next }),
    reject: (next: string, cause: unknown = new Error("unplayable")) => take(next).reject(cause),
  }
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe("async playback session", () => {
  test("rapid Next presses only play the last track", async () => {
    const fake = fakeEngine()
    const playback = createPlayback(fake.engine)
    let queue: PlayQueue = playFromList(emptyQueue(), "/a", ["/a", "/b", "/c", "/d"])
    const setQueue = (next: PlayQueue) => {
      queue = next
    }

    const first = playback.applyStep(advanceQueue(queue, yes, { manual: true }), yes, setQueue)
    const second = playback.applyStep(advanceQueue(queue, yes, { manual: true }), yes, setQueue)
    const third = playback.applyStep(advanceQueue(queue, yes, { manual: true }), yes, setQueue)
    expect(queue.current).toBe("/d")
    expect(fake.hasLoad("/b")).toBe(true)
    expect(fake.hasLoad("/c")).toBe(true)
    expect(fake.hasLoad("/d")).toBe(true)

    fake.resolve("/b")
    fake.resolve("/c")
    fake.resolve("/d")
    await Promise.all([first, second, third])

    expect(fake.playCalls).toEqual(["/d"])
    expect(fake.path).toBe("/d")
    expect(fake.playing).toBe(true)
    expect(queue.current).toBe("/d")
  })

  test("a stale load does not override a newer one", async () => {
    const fake = fakeEngine()
    const playback = createPlayback(fake.engine)

    const older = playback.playPathAsync("/old")
    const newer = playback.playPathAsync("/new")
    expect(playback.pendingPath()).toBe("/new")

    fake.resolve("/old")
    await settle()
    expect(fake.playCalls).toEqual([])
    expect(fake.playing).toBe(false)

    fake.resolve("/new")
    expect(await older).toBe("stale")
    expect(await newer).toBe("played")
    expect(fake.playCalls).toEqual(["/new"])
    expect(fake.path).toBe("/new")
    expect(playback.pendingPath()).toBeNull()
  })

  test("auto-advance loads the next track on the async path", async () => {
    const fake = fakeEngine()
    const playback = createPlayback(fake.engine)
    let queue: PlayQueue = playFromList(emptyQueue(), "/a", ["/a", "/b", "/c"])
    const setQueue = (next: PlayQueue) => {
      queue = next
    }
    const step = advanceQueue(queue, yes)
    expect(step.play).toBe("/b")

    const done = playback.applyStep(step, yes, setQueue)
    expect(queue.current).toBe("/b")
    expect(fake.hasLoad("/b")).toBe(true)
    expect(playback.isLoading()).toBe(true)

    fake.resolve("/b")
    await done

    expect(fake.playCalls).toEqual(["/b"])
    expect(queue.current).toBe("/b")
    expect(queue.next).toEqual(["/c"])
  })

  test("a failed async load skips ahead and does not break the queue", async () => {
    const fake = fakeEngine()
    const playback = createPlayback(fake.engine)
    let queue: PlayQueue = playFromList(emptyQueue(), "/bad", ["/bad", "/good", "/later"])
    const setQueue = (next: PlayQueue) => {
      queue = next
    }

    const done = playback.applyStep({ queue, play: "/bad", ended: false }, yes, setQueue)
    fake.reject("/bad")
    await settle()
    expect(queue.current).toBe("/good")
    expect(fake.hasLoad("/good")).toBe(true)

    fake.resolve("/good")
    await expect(done).resolves.toBeUndefined()

    expect(fake.playCalls).toEqual(["/good"])
    expect(queue.current).toBe("/good")
    expect(queue.next).toEqual(["/later"])
    expect(queue.context).not.toContain("/bad")
    expect(playback.pendingPath()).toBeNull()
  })

  test("a load followed by a quick second load leaves only one active producer", async () => {
    const fake = fakeEngine()
    const playback = createPlayback(fake.engine)
    const first = playback.playPathAsync("/one")
    const second = playback.playPathAsync("/two")
    expect(playback.pendingPath()).toBe("/two")
    fake.resolve("/one")
    fake.resolve("/two")
    expect(await first).toBe("stale")
    expect(await second).toBe("played")
    expect(fake.playCalls).toEqual(["/two"])
    expect(fake.path).toBe("/two")
    expect(fake.playing).toBe(true)
    expect(playback.pendingPath()).toBeNull()
  })

  test("toggle during a pending load does not throw", () => {
    const fake = fakeEngine()
    const playback = createPlayback(fake.engine)
    void playback.playPathAsync("/a")
    expect(() => playback.togglePlayback()).not.toThrow()
    expect(() => playback.togglePlayback("/a")).not.toThrow()
    expect(fake.playCalls).toEqual([])
  })
})
