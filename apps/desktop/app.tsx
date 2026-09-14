import { render } from "@gpuix/react"

import { MuseApp } from "./src/library-app.tsx"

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
    titlebarTransparent: true,
    windowBackground: process.platform === "darwin" ? "blurred" : "opaque",
    trafficLightX: 16,
    trafficLightY: 17,
    focus: process.env.GPUIX_BACKGROUND !== "1",
  })
}

export { MuseApp }
