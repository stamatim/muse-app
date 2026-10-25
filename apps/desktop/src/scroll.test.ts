import { describe, expect, test } from "bun:test"

import { isBoundedScroller, isScrollY, paneColumn, scrollY, scrollYGrow } from "./scroll.ts"
import { measure } from "./theme.ts"

describe("scroll region contracts", () => {
  test("vertical scrollers are overflow-y only, with minHeight 0", () => {
    expect(scrollY.overflowY).toBe("scroll")
    expect(scrollY.minHeight).toBe(0)
    expect("overflow" in scrollY).toBe(false)
    expect(isScrollY(scrollY)).toBe(true)
    expect(isScrollY({ overflow: "scroll", minHeight: 0 })).toBe(false)
  })

  test("growing panes and max-height lists both count as bounded", () => {
    expect(isBoundedScroller(scrollYGrow)).toBe(true)
    expect(isBoundedScroller({ ...scrollY, maxHeight: measure.queueMax })).toBe(true)
    expect(isBoundedScroller({ ...scrollY, height: "100%" })).toBe(true)
    expect(isBoundedScroller({ overflowY: "scroll", minHeight: 8 })).toBe(false)
    expect(paneColumn.minHeight).toBe(0)
    expect(paneColumn.flexGrow).toBe(1)
  })

  test("desktop source does not use two-axis overflow scroll", async () => {
    const glob = new Bun.Glob("**/*.{ts,tsx}")
    const offenders: string[] = []
    for await (const file of glob.scan(import.meta.dir)) {
      if (file.endsWith(".test.ts") || file.endsWith(".test.tsx") || file === "scroll.ts") continue
      const text = await Bun.file(`${import.meta.dir}/${file}`).text()
      if (/overflow:\s*"scroll"/.test(text)) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })
})
