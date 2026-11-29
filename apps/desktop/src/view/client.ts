import { Effect, Stream } from "effect"
import { AtomRpc } from "effect/reactivity"
import { MuseRpcs } from "@muse/contract"
import { clientProtocol } from "@muse/contract/channel"

import { channel } from "./channel-electrobun.ts"

class MuseClient extends AtomRpc.Service<MuseClient>()("muse/MuseClient", {
  group: MuseRpcs,
  protocol: clientProtocol(channel),
}) {}

/** The Inbox as the domain last sent it. */
export const inboxAtom = MuseClient.runtime.atom(
  Stream.unwrap(Effect.map(MuseClient, (client) => client("WatchInbox", undefined))),
)

export const openVaultAtom = MuseClient.mutation("OpenVault")

/** Asks for a folder and opens it. Does nothing if the user cancels. */
export const chooseVaultAtom = MuseClient.runtime.fn(
  Effect.fnUntraced(function* (_: void) {
    const client = yield* MuseClient
    const path = yield* client("ChooseVaultFolder", undefined)
    if (path) yield* client("OpenVault", { path })
  }),
)
