type Spawn = typeof Bun.spawn

const run = async (args: string[], spawn: Spawn): Promise<boolean> => {
  try {
    const proc = spawn(args, { stdout: "pipe", stderr: "pipe" })
    return (await proc.exited) === 0
  } catch {
    return false
  }
}

export const copyText = async (text: string, spawn: Spawn = Bun.spawn): Promise<boolean> => {
  if (process.platform === "darwin") {
    const proc = spawn(["pbcopy"], { stdin: "pipe", stdout: "pipe", stderr: "pipe" })
    proc.stdin.write(text)
    proc.stdin.end()
    return (await proc.exited) === 0
  }
  for (const args of [
    ["wl-copy"],
    ["xclip", "-selection", "clipboard"],
  ]) {
    try {
      const proc = spawn(args, { stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      proc.stdin.write(text)
      proc.stdin.end()
      if ((await proc.exited) === 0) return true
    } catch {
      // Try another clipboard helper.
    }
  }
  return false
}

export const revealPath = async (path: string, spawn: Spawn = Bun.spawn): Promise<boolean> => {
  if (process.platform === "darwin") return run(["open", "-R", path], spawn)
  const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) || "/" : "."
  return run(["xdg-open", dir], spawn)
}
