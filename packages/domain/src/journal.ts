import { Clock, Effect } from "effect"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import { stringify } from "yaml"

import { MuseFs } from "./fs.ts"
import type { Vault } from "./vault.ts"

/** Paths are relative to the vault (ADR-0020). */
export type JournalChange =
  | { readonly move: { readonly from: string; readonly to: string } }
  /** `before` names a file beside the entry holding the old cover, or is null when there was none. */
  | { readonly cover: { readonly path: string; readonly before: string | null } }

export type JournalAction = "approve" | "unprocess" | "set cover"

type Plan = {
  readonly action: JournalAction
  readonly changes: readonly JournalChange[]
}

/**
 * One file per action in `.muse/journal`, written before anything else is touched, so an
 * interrupted action can be finished or rolled back (#60).
 */
export const openJournal = (vault: Vault) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const dir = join(vault.museDir, "journal")

    const newId = Effect.map(
      Clock.currentTimeMillis,
      (now) => `${new Date(now).toISOString().replaceAll(":", "-")}-${randomUUID().slice(0, 8)}`,
    )

    return {
      /** Keeps the old cover beside the entry that replaces it. */
      keepCover: (id: string, bytes: Uint8Array) => {
        const name = `${id}.cover`
        return Effect.as(fs.writeAtomic(join(dir, name), bytes), name)
      },
      newId,
      /** Records the plan, runs it, then records how it ended. */
      during: <A, E extends { readonly reason: string }, R>(id: string, plan: Plan, run: Effect.Effect<A, E, R>) =>
        Effect.gen(function* () {
          const at = new Date(yield* Clock.currentTimeMillis).toISOString()
          const write = (state: "started" | "done" | "failed", reason?: string) =>
            fs.writeAtomic(
              join(dir, `${id}.yaml`),
              stringify({ id, at, action: plan.action, state, ...(reason ? { reason } : {}), changes: plan.changes }),
            )
          yield* write("started")
          const result = yield* run.pipe(Effect.tapError((error) => Effect.ignore(write("failed", error.reason))))
          // The change itself is done. An entry left at `started` is checked against the disk by recovery.
          yield* write("done").pipe(
            Effect.tapError((error) => Effect.logWarning("Journal", error)),
            Effect.ignore,
          )
          return result
        }),
    }
  })
