import { render } from "@gpuix/react"

import { MuseApp } from "./src/library-app.tsx"
import { SIDEBAR_MIN } from "./src/pane-resize.ts"
import { PLAYER_MIN } from "./src/player-chrome.ts"
import { SIDEBAR_EDGE } from "./src/pane-resize.ts"

/** Narrowest window where the player bar still fits beside the narrowest sidebar. */
const MIN_WIDTH = SIDEBAR_MIN + SIDEBAR_EDGE + PLAYER_MIN
/** Room header, column head, a few rows, player and status strip. */
const MIN_HEIGHT = 600

const isEntryPoint =
  typeof Bun !== "undefined" ? Bun.isStandaloneExecutable || Bun.main === import.meta.path : false

if (isEntryPoint) {
  if (process.platform === "win32") {
    throw new Error("Muse does not support Windows.")
  }
  render(<MuseApp />, {
    title: "Muse",
    appName: "Muse",
    width: 1280,
    height: 800,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    titlebarTransparent: true,
    windowBackground: process.platform === "darwin" ? "blurred" : "opaque",
    trafficLightX: 16,
    trafficLightY: 17,
    focus: process.env.GPUIX_BACKGROUND !== "1",
  })
}

export { MuseApp }
