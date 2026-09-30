export const pickFolder = async (prompt = "Choose a folder"): Promise<string | null> => {
  if (process.platform === "win32") return null
  if (process.platform === "darwin") {
    const script = `try
  POSIX path of (choose folder with prompt ${JSON.stringify(prompt)})
on error
  return ""
end try`
    const proc = Bun.spawn(["osascript", "-e", script], { stdout: "pipe", stderr: "pipe" })
    const text = (await new Response(proc.stdout).text()).trim()
    return text || null
  }
  try {
    const proc = Bun.spawn(["zenity", "--file-selection", "--directory", `--title=${prompt}`], {
      stdout: "pipe",
      stderr: "pipe",
    })
    const code = await proc.exited
    const text = (await new Response(proc.stdout).text()).trim()
    if (code === 0 && text) return text
  } catch {
    return null
  }
  return null
}
