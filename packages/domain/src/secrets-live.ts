import { Effect, Layer } from "effect"

import { Secrets, SecretsFailed } from "./ports.ts"

const SERVICE = "app.stamatim.muse"

const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => new SecretsFailed({ cause: cause instanceof Error ? cause.message : String(cause) }),
  })

/** The Keychain, or the system's own equivalent on Linux. */
export const SecretsLive = Layer.succeed(Secrets, {
  get: (name) => attempt(() => Bun.secrets.get({ service: SERVICE, name })),
  set: (name, value) =>
    attempt(async () => {
      if (value === null) await Bun.secrets.delete({ service: SERVICE, name })
      else await Bun.secrets.set({ service: SERVICE, name, value })
    }),
})
