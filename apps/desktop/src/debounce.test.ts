import { describe, expect, test } from "bun:test"

import { debounce } from "./debounce.ts"

describe("debounce", () => {
  test("collapses rapid calls and waits ~150ms", async () => {
    const seen: string[] = []
    const run = debounce((value: string) => {
      seen.push(value)
    }, 150)
    run("a")
    run("ab")
    run("abc")
    expect(seen).toEqual([])
    await Bun.sleep(80)
    expect(seen).toEqual([])
    await Bun.sleep(100)
    expect(seen).toEqual(["abc"])
  })

  test("cancel drops the pending call", async () => {
    let n = 0
    const run = debounce(() => {
      n += 1
    }, 40)
    run()
    run.cancel()
    await Bun.sleep(60)
    expect(n).toBe(0)
  })
})
