import { Effect, Stream } from "effect"
import { Atom, AtomRpc } from "effect/reactivity"
import { MuseRpcs } from "@muse/contract"
import { clientProtocol } from "@muse/contract/channel"

import { channel } from "./channel-electrobun.ts"
import { audioMime } from "./preview-time.ts"

class MuseClient extends AtomRpc.Service<MuseClient>()("muse/MuseClient", {
  group: MuseRpcs,
  protocol: clientProtocol(channel),
}) {}

/** The Inbox as the domain last sent it. */
export const inboxAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchInbox", undefined))),
)

/** Recent actions, newest first. */
export const historyAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchHistory", undefined))),
)

/** Everything in Cold storage. */
export const coldStorageAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchColdStorage", undefined))),
)

/** Everything in the Library. */
export const libraryAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchLibrary", undefined))),
)

// Dropped as soon as it isn't shown, so stepping through the Library leaves nothing watching behind it.
const libraryTrackFamily = Atom.family((path: string) =>
  MuseClient.runtime.atom(Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchLibraryTrack", { path })))),
)

/** One Library track as the inspector shows it, with its Origins. Null when nothing has been read there. */
export const libraryTrackAtom = (path: string) => libraryTrackFamily(path)

/** The Macs that share what their rekordbox has. */
export const rekordboxMacsAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchRekordboxMacs", undefined))),
)

/** Whether this machine may change the vault. */
export const writerAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchWriter", undefined))),
)

/** This Mac's Beatport account. */
export const beatportAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchBeatport", undefined))),
)

/** Everything Muse asks Beatport from now on. Only the newest is kept: subscribe to hear each one. */
export const beatportRequestsAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchBeatportRequests", undefined))),
)

/** When this vault is enriched, and what the user has asked to be. */
export const enrichmentAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchEnrichment", undefined))),
)

export const setEnrichmentModeAtom = MuseClient.mutation("SetEnrichmentMode")
export const enrichNowAtom = MuseClient.mutation("EnrichNow")
export const openedInboxAtom = MuseClient.mutation("OpenedInbox")

/** The user's genres, and the Beatport genres mapped to them. */
export const genresAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchGenres", undefined))),
)
export const setGenresAtom = MuseClient.mutation("SetGenres")
export const mapGenreAtom = MuseClient.mutation("MapGenre")

/** This Mac's connection to Spotify. */
export const spotifyAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchSpotify", undefined))),
)
export const connectSpotifyAtom = MuseClient.mutation("ConnectSpotify")
export const disconnectSpotifyAtom = MuseClient.mutation("DisconnectSpotify")

export const signInAtom = MuseClient.mutation("SignIn")
export const signOutAtom = MuseClient.mutation("SignOut")
export const takeOverAtom = MuseClient.mutation("TakeOver")

export const openVaultAtom = MuseClient.mutation("OpenVault")

/** Asks for a folder and opens it. Does nothing if the user cancels. */
export const chooseVaultAtom = MuseClient.runtime.fn(
  Effect.fnUntraced(function* (_: void) {
    const client = yield* MuseClient
    const path = yield* client("ChooseVaultFolder", undefined)
    if (path) yield* client("OpenVault", { path })
  }),
)

export const approveAtom = MuseClient.mutation("Approve")
export const approveAllAtom = MuseClient.mutation("ApproveAll")
export const editTagsAtom = MuseClient.mutation("EditTags")
export const findMatchesAtom = MuseClient.mutation("FindMatches")
export const forgetMacAtom = MuseClient.mutation("ForgetMac")
export const resolveCardAtom = MuseClient.mutation("ResolveCard")
export const resolveConflictAtom = MuseClient.mutation("ResolveConflict")
export const resolveVersionAtom = MuseClient.mutation("ResolveVersion")
export const resolveMatchAtom = MuseClient.mutation("ResolveMatch")
export const restoreAtom = MuseClient.mutation("Restore")
export const trashUnplayableAtom = MuseClient.mutation("TrashUnplayable")
export const undoAtom = MuseClient.mutation("Undo")
export const setCoverAtom = MuseClient.mutation("SetCover")
export const takeValueAtom = MuseClient.mutation("UseValue")

type CoverKey = { readonly path: string; readonly revision: string; readonly size: "small" | "full" }

const coverFamily = Atom.family((key: string) => {
  const { path, size } = JSON.parse(key) as CoverKey
  return MuseClient.runtime
    .atom(
      Effect.gen(function* () {
        const client = yield* MuseClient
        const cover = yield* client("GetCover", { path, size })
        if (!cover) return null
        return yield* Effect.acquireRelease(
          Effect.sync(() => URL.createObjectURL(new Blob([cover.bytes as BlobPart], { type: cover.mime }))),
          (url) => Effect.sync(() => URL.revokeObjectURL(url)),
        )
      }),
    )
    .pipe(Atom.setIdleTTL("1 minute"))
})

/** A URL for a track's cover. The revision is part of the key, so a new cover is a new atom. */
export const coverAtom = ({ path, revision, size }: CoverKey) => coverFamily(JSON.stringify({ path, revision, size }))

type AudioKey = { readonly path: string; readonly revision: string }

// Dropped as soon as nothing plays it, so a long preview never stays in memory.
const audioFamily = Atom.family((key: string) => {
  const { path } = JSON.parse(key) as AudioKey
  return MuseClient.runtime.atom(
    Effect.gen(function* () {
      const client = yield* MuseClient
      const chunks = yield* client("ReadAudio", { path }).pipe(Stream.runCollect)
      return yield* Effect.acquireRelease(
        Effect.sync(() => URL.createObjectURL(new Blob(chunks as BlobPart[], { type: audioMime(path) }))),
        (url) => Effect.sync(() => URL.revokeObjectURL(url)),
      )
    }),
  )
})

/** A URL for a track's audio, for the quick preview. The revision is part of the key, so a new file is fetched again. */
export const audioAtom = ({ path, revision }: AudioKey) => audioFamily(JSON.stringify({ path, revision }))
