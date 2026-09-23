import { Context, Effect, Layer } from "effect"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"

import { IngestFailed, YtDlpMissing } from "./errors.ts"

export type DownloadResult = {
  path: string
  receipt: string
  url: string
}

export class Downloader extends Context.Tag("Downloader")<
  Downloader,
  {
    downloadToInbox(url: string, inboxPath: string): Effect.Effect<DownloadResult, YtDlpMissing | IngestFailed>
  }
>() {}

export const bundledResource = (
  kind: "bin" | "native",
  name: string,
  execPath = process.execPath,
): string => join(dirname(execPath), "..", "Resources", kind, name)

export const findYtDlp = (opts?: {
  env?: NodeJS.Dict<string>
  execPath?: string
  standalone?: boolean
  which?: (command: string) => string | null
}): string | null => {
  const env = opts?.env ?? process.env
  const execPath = opts?.execPath ?? process.execPath
  const standalone =
    opts?.standalone ?? (typeof Bun !== "undefined" && Boolean(Bun.isStandaloneExecutable))
  const which = opts?.which ?? ((command: string) => Bun.which(command) ?? null)

  const override = env.MUSE_YT_DLP
  if (override && existsSync(override)) return override
  if (standalone) {
    const bundled = bundledResource("bin", "yt-dlp", execPath)
    if (existsSync(bundled)) return bundled
  }
  return which("yt-dlp")
}

export const YtDlpLive = Layer.succeed(Downloader, {
  downloadToInbox: (url, inboxPath) =>
    Effect.tryPromise({
      try: async () => {
        const binary = findYtDlp()
        if (!binary) {
          throw new YtDlpMissing()
        }
        const output = `${inboxPath}/%(title).200B.%(ext)s`
        const proc = Bun.spawn(
          [
            binary,
            "--no-playlist",
            "--no-overwrites",
            "-o",
            output,
            "--print",
            "after_move:%(filepath)s",
            "--print",
            "after_move:%(extractor)s:%(id)s",
            url,
          ],
          { stdout: "pipe", stderr: "pipe" },
        )
        const [stdout, stderr, code] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ])
        if (code !== 0) {
          throw new IngestFailed({ url, cause: stderr.trim() || `yt-dlp exited ${code}` })
        }
        const lines = stdout
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
        const path = lines[0]
        const receipt = lines[1] ?? ""
        if (!path) {
          throw new IngestFailed({ url, cause: "yt-dlp printed no filepath" })
        }
        return { path, receipt, url }
      },
      catch: (cause) => {
        if (cause instanceof YtDlpMissing || cause instanceof IngestFailed) return cause
        return new IngestFailed({ url, cause: cause instanceof Error ? cause.message : String(cause) })
      },
    }),
})
