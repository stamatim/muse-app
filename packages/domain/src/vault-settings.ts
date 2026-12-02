import { Effect, SubscriptionRef } from "effect"
import { join } from "node:path"
import { ChangeFailed, ENRICHMENT_MODES, type EnrichmentMode } from "@muse/contract"
import { Document, parseDocument } from "yaml"

import { MuseFs } from "./fs.ts"
import { toVaultPath, type Vault } from "./vault.ts"

const isMode = (value: unknown): value is EnrichmentMode => ENRICHMENT_MODES.includes(value as EnrichmentMode)

/** One that can't be read is as good as none: it is Muse's own, and only says how Muse behaves. */
const documentOf = (text: string): Document => {
  const document = parseDocument(text)
  return document.errors.length > 0 ? new Document({}) : document
}

/**
 * The vault's settings, in `.muse/settings.yaml` so that every Mac has them (#54). Read when the rooms open;
 * only the Writer changes them. Anything else in the file is kept, comments too.
 */
export const openVaultSettings = (vault: Vault) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const path = join(vault.museDir, "settings.yaml")
    const read = Effect.flatMap(fs.exists(path), (exists) => (exists ? fs.readText(path) : Effect.succeed(""))).pipe(
      Effect.tapError((error) => Effect.logWarning("Vault settings", error)),
      Effect.catch(() => Effect.succeed("")),
      Effect.map(documentOf),
    )
    const said = (yield* read).get("enrichment")
    const enrichmentMode = yield* SubscriptionRef.make<EnrichmentMode>(isMode(said) ? said : "automatic")

    const setEnrichmentMode = Effect.fnUntraced(function* (mode: EnrichmentMode) {
      const document = yield* read
      document.set("enrichment", mode)
      yield* fs
        .writeAtomic(path, String(document))
        .pipe(Effect.mapError((error) => new ChangeFailed({ path: toVaultPath(vault, path), reason: error.cause })))
      yield* SubscriptionRef.set(enrichmentMode, mode)
    })

    return { enrichmentMode, setEnrichmentMode }
  })

export type VaultSettings = Effect.Success<ReturnType<typeof openVaultSettings>>
