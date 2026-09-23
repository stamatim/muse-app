"use strict"

const { existsSync } = require("node:fs")
const { dirname, join } = require("node:path")

const isStandalone = () => {
  try {
    return typeof Bun !== "undefined" && Boolean(Bun.isStandaloneExecutable)
  } catch {
    return false
  }
}

const addonSearchDirs = (env = process.env, execPath = process.execPath, standalone = isStandalone()) => {
  const dirs = []
  if (env.MUSE_NATIVE_DIR) dirs.push(env.MUSE_NATIVE_DIR)
  if (standalone) {
    const execDir = dirname(execPath)
    dirs.push(join(execDir, "..", "Resources", "native"))
    dirs.push(execDir)
  }
  return dirs
}

const addonCandidates = (name, dir, platform = process.platform, arch = process.arch) => {
  return [
    join(dir, `${name}.node`),
    join(dir, `${name}.${platform}-${arch}.node`),
    join(dir, `${name}.${platform}-${arch}-gnu.node`),
  ]
}

const findAddonPath = (name, options = {}) => {
  const env = options.env ?? process.env
  const execPath = options.execPath ?? process.execPath
  const standalone = options.standalone ?? isStandalone()
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  for (const dir of addonSearchDirs(env, execPath, standalone)) {
    for (const file of addonCandidates(name, dir, platform, arch)) {
      if (existsSync(file)) return file
    }
  }
  return null
}

const loadAddon = (name, fallback) => {
  const path = findAddonPath(name)
  if (path) return require(path)
  return fallback()
}

module.exports = {
  addonCandidates,
  addonSearchDirs,
  findAddonPath,
  loadAddon,
}
