import { existsSync } from "node:fs"
import { dirname, join } from "node:path"

const prepareStandalone = () => {
  if (typeof Bun === "undefined" || !Bun.isStandaloneExecutable) return
  const execDir = dirname(process.execPath)
  const nativeDir = join(execDir, "..", "Resources", "native")
  const gpuix = join(nativeDir, "gpuix-native.node")
  if (existsSync(gpuix)) {
    process.env.NAPI_RS_NATIVE_LIBRARY_PATH = gpuix
  }
  if (existsSync(nativeDir)) {
    process.env.MUSE_NATIVE_DIR = nativeDir
  }
  const binDir = join(execDir, "..", "Resources", "bin")
  if (existsSync(binDir)) {
    const rest = process.env.PATH ?? ""
    process.env.PATH = rest ? `${binDir}:${rest}` : binDir
  }
}

prepareStandalone()

await import("./app.tsx")
