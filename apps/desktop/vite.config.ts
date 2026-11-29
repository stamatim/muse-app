import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

import { electrobunViteAliases } from "./.hutch/devkit/api/config/electrobun-vite.ts"

// The main process is bundled by Electrobun; Vite only builds the view.
export default defineConfig({
  root: "src/view",
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: { alias: electrobunViteAliases("./.hutch/devkit") },
  // Fonts stay as files next to the stylesheet, so nothing is fetched at run time.
  build: { outDir: "../../dist", emptyOutDir: true, assetsInlineLimit: 0, target: "safari18" },
})
