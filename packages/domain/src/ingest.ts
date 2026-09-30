import { Context, Effect, Layer } from "effect"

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

export const YtDlpLive = Layer.succeed(Downloader, {
  downloadToInbox: (url, inboxPath) =>
    Effect.tryPromise({
      try: async () => {
        const which = Bun.spawn(["which", "yt-dlp"], { stdout: "pipe", stderr: "pipe" })
        const whichCode = await which.exited
        if (whichCode !== 0) {
          throw new YtDlpMissing()
        }
        const output = `${inboxPath}/%(title).200B.%(ext)s`
        const proc = Bun.spawn(
          [
            "yt-dlp",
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
