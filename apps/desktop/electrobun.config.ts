import type { ElectrobunConfig } from "electrobun"

export default {
  app: {
    name: "Muse",
    identifier: "app.stamatim.muse",
    version: "0.1.0",
  },
  build: {
    mainProcess: "bun",
    bun: { entrypoint: "src/main/index.ts" },
    copy: {
      "dist/index.html": "views/main/index.html",
      "dist/assets": "views/main/assets",
    },
    watchIgnore: ["dist/**"],
    mac: { icons: "assets/icon/AppIcon.iconset" },
  },
} satisfies ElectrobunConfig
