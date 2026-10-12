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
  for (const args of [
    ["zenity", "--file-selection", "--directory", `--title=${prompt}`],
    ["kdialog", "--getexistingdirectory", ".", "--title", prompt],
  ]) {
    try {
      const proc = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" })
      const [code, text] = await Promise.all([
        proc.exited,
        new Response(proc.stdout).text(),
      ])
      if (code === 0 && text.trim()) return text.trim()
    } catch {
      // Try another available desktop folder picker.
    }
  }
  return null
}
