import { Effect, Layer } from "effect"
import { homedir, platform } from "node:os"

import { type RekordboxReading, RekordboxReader, RekordboxUnreadable } from "./ports.ts"

const unreadable = (cause: unknown) =>
  new RekordboxUnreadable({ cause: cause instanceof Error ? cause.message : String(cause) })

const read = (since: string | null) =>
  Effect.tryPromise({
    try: async (): Promise<RekordboxReading> => {
      const native = await import("@muse/identity")
      const { stamp, paths } = await native.readRekordbox(homedir(), since)
      if (!paths) return { state: "unchanged" }
      return stamp === undefined ? { state: "absent" } : { state: "read", stamp, paths }
    },
    catch: unreadable,
  })

/** There is no rekordbox for Linux. */
export const RekordboxReaderLive = Layer.succeed(RekordboxReader, {
  read: (since) => (platform() === "darwin" ? read(since) : Effect.succeed({ state: "absent" })),
})
