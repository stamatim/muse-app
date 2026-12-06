import { Context, Effect } from "effect"

import { IdentityFailed } from "./errors.ts"
import type { WorkComparison } from "./identity-policy.ts"
import type { AudioTags, ProbeResult } from "./types.ts"

export class IdentityEngine extends Context.Service<
  IdentityEngine,
  {
    probe(path: string): Effect.Effect<ProbeResult, IdentityFailed>
    sameWork(a: ProbeResult, b: ProbeResult): Effect.Effect<boolean>
    /** Whether two fingerprints are of one recording, whatever it was encoded with. */
    sameRecording(a: Uint32Array, b: Uint32Array): Effect.Effect<boolean>
    compare(a: ProbeResult, b: ProbeResult): Effect.Effect<WorkComparison>
    readTags(path: string): Effect.Effect<AudioTags, IdentityFailed>
    writeTags(path: string, tags: AudioTags): Effect.Effect<void, IdentityFailed>
    readCover(path: string): Effect.Effect<{ mime: string; bytes: Uint8Array } | null, IdentityFailed>
    writeCover(path: string, mime: string, bytes: Uint8Array): Effect.Effect<void, IdentityFailed>
    /** Other pictures in the file stay. */
    removeCover(path: string): Effect.Effect<void, IdentityFailed>
    /**
     * The same samples in an AIFF, without tags or cover. Fails for a WAV it can't carry over bit for bit, and when
     * `dest` exists.
     */
    convertWavToAiff(source: string, dest: string): Effect.Effect<void, IdentityFailed>
  }
>()("muse/IdentityEngine") {}
