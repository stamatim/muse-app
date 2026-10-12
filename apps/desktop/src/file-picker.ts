import { extname } from "node:path"

export const COVER_EXTENSIONS = [".jpg", ".jpeg", ".png", ".gif", ".webp"] as const

export const isCoverFile = (path: string): boolean =>
  COVER_EXTENSIONS.includes(extname(path).toLowerCase() as (typeof COVER_EXTENSIONS)[number])

export const coverMime = (path: string): string => {
  switch (extname(path).toLowerCase()) {
    case ".png":
      return "image/png"
    case ".gif":
      return "image/gif"
    case ".webp":
      return "image/webp"
    default:
      return "image/jpeg"
  }
}

export const pickCoverFile = async (prompt = "Choose cover art"): Promise<string | null> => {
  if (process.platform === "win32") return null
  if (process.platform === "darwin") {
    const script = `try
  POSIX path of (choose file with prompt ${JSON.stringify(prompt)} of type {"public.jpeg", "public.png", "public.gif", "public.webp", "JPEG", "PNG", "GIF"} without invisibles)
on error
  return ""
end try`
    const proc = Bun.spawn(["osascript", "-e", script], { stdout: "pipe", stderr: "pipe" })
    const text = (await new Response(proc.stdout).text()).trim()
    return text || null
  }
  for (const args of [
    ["zenity", "--file-selection", `--title=${prompt}`, "--file-filter=Images | *.jpg *.jpeg *.png *.gif *.webp"],
    ["kdialog", "--getopenfilename", ".", "*.jpg *.jpeg *.png *.gif *.webp", "--title", prompt],
  ]) {
    try {
      const proc = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" })
      const [code, text] = await Promise.all([proc.exited, new Response(proc.stdout).text()])
      if (code === 0 && text.trim()) return text.trim()
    } catch {
      // Try another available desktop file picker.
    }
  }
  return null
}

export const coverPickHint = (): string =>
  "File picker was cancelled or isn’t available. Type an image path, or drop a file onto the cover."
