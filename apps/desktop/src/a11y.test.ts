import { describe, expect, test } from "bun:test"

import {
  a11y,
  isActivateKey,
  nowPlayingAnnounce,
  seekValueText,
  trackRowLabel,
  volumeValueText,
} from "./a11y.ts"

describe("accesskit helpers", () => {
  test("button-shaped props carry a role and name", () => {
    expect(a11y({ role: "button", "aria-label": "Play" })).toEqual({
      role: "button",
      "aria-label": "Play",
    })
  })

  test("switch uses aria-checked and toggle buttons use aria-pressed", () => {
    expect(a11y({ role: "switch", "aria-label": "DJ library", "aria-checked": true })).toEqual({
      role: "switch",
      "aria-label": "DJ library",
      "aria-checked": true,
    })
    expect(a11y({ role: "button", "aria-label": "Shuffle on", "aria-pressed": true })).toEqual({
      role: "button",
      "aria-label": "Shuffle on",
      "aria-pressed": true,
    })
  })

  test("Toggle and IconButton source expose the correct ARIA state", async () => {
    const toggle = await Bun.file(new URL("./components/ui/toggle.tsx", import.meta.url)).text()
    const icon = await Bun.file(new URL("./components/ui/icon-button.tsx", import.meta.url)).text()
    expect(toggle).toContain('"aria-checked"')
    expect(toggle).not.toContain('"aria-selected"')
    expect(icon).toContain('"aria-pressed"')
    expect(icon).not.toContain('"aria-selected"')
  })

  test("Enter and Space activate a focused control", () => {
    expect(isActivateKey("enter")).toBe(true)
    expect(isActivateKey("Enter")).toBe(true)
    expect(isActivateKey("space")).toBe(true)
    expect(isActivateKey(" ")).toBe(true)
    expect(isActivateKey("left")).toBe(false)
    expect(isActivateKey("escape")).toBe(false)
  })

  test("volume and seek expose spoken values", () => {
    expect(volumeValueText(0)).toBe("0 percent")
    expect(volumeValueText(0.42)).toBe("42 percent")
    expect(volumeValueText(0.72)).toBe("72 percent")
    expect(volumeValueText(1.4)).toBe("100 percent")
    expect(seekValueText("1:02", "4:10")).toBe("1:02 of 4:10")
  })

  test("now playing status names the track and play state", () => {
    expect(nowPlayingAnnounce("Night Bus", "Dusk", true, true)).toBe("Now playing Night Bus, Dusk")
    expect(nowPlayingAnnounce("Night Bus", "", false, true)).toBe("Paused Night Bus")
    expect(nowPlayingAnnounce("Night Bus", "Dusk", false, false)).toBe("Nothing playing")
  })

  test("track rows include title, artist, time, and unplayable", () => {
    expect(trackRowLabel("Night Bus", "Dusk", "4:12", true)).toBe("Night Bus, Dusk, 4:12")
    expect(trackRowLabel("Sketch", null, "0:48", false)).toBe("Sketch, 0:48, Unplayable")
  })
})
