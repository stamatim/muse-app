import { Cause, Effect, Layer, Queue, Stream } from "effect"
import { watch } from "node:fs"
import { join } from "node:path"

import { VaultWatcher, WatchFailed } from "./ports.ts"

/** The operating system's own file events (FSEvents on macOS). */
export const VaultWatcherLive = Layer.succeed(VaultWatcher, {
  watch: (root) =>
    Effect.gen(function* () {
      const queue = yield* Queue.unbounded<string, WatchFailed>()
      const failed = (cause: unknown) =>
        new WatchFailed({ root, cause: cause instanceof Error ? cause.message : String(cause) })
      yield* Effect.acquireRelease(
        Effect.try({
          try: () => {
            const watcher = watch(root, { recursive: true }, (_event, name) => {
              // No name means "something changed": look at everything.
              Queue.offerUnsafe(queue, name ? join(root, name.toString()) : root)
            })
            watcher.on("error", (cause) => Queue.failCauseUnsafe(queue, Cause.fail(failed(cause))))
            return watcher
          },
          catch: failed,
        }),
        (watcher) => Effect.sync(() => watcher.close()),
      )
      return Stream.fromQueue(queue)
    }),
})
