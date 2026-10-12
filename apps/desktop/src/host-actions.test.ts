import { describe, expect, test } from "bun:test"

import { copyText, revealPath } from "./host-actions.ts"

const fakeSpawn = (seen: string[][]) =>
  ((args: string[]) => {
    seen.push(args)
    return {
      stdin: { write() {}, end() {} },
      stdout: new ReadableStream(),
      stderr: new ReadableStream(),
      exited: Promise.resolve(0),
    }
  }) as unknown as typeof Bun.spawn

describe("host actions", () => {
  test("copy and reveal pick a platform command", async () => {
    const seen: string[][] = []
    const spawn = fakeSpawn(seen)
    if (process.platform === "darwin") {
      expect(await copyText("/vault/a.wav", spawn)).toBe(true)
      expect(seen[0]?.[0]).toBe("pbcopy")
      expect(await revealPath("/vault/a.wav", spawn)).toBe(true)
      expect(seen[1]).toEqual(["open", "-R", "/vault/a.wav"])
    } else {
      expect(await copyText("path", spawn)).toBe(true)
      expect(["wl-copy", "xclip"]).toContain(seen[0]?.[0])
      expect(await revealPath("/vault/a.wav", spawn)).toBe(true)
      expect(seen.at(-1)?.[0]).toBe("xdg-open")
    }
  })
})
