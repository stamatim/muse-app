import { Effect, Layer, ManagedRuntime } from "effect"
import { RpcServer } from "effect/rpc"
import { join } from "node:path"
import { MuseRpcs } from "@muse/contract"
import { serverProtocol } from "@muse/contract/channel"
import {
  BeatportLive,
  machineStateLayer,
  MuseFsLive,
  MuseServerLayer,
  NativeIdentityLive,
  RekordboxReaderLive,
  SecretsLive,
  Shell,
  SpotifyLive,
  VaultWatcherLive,
} from "@muse/domain"

import { chooseFolder, onBeforeQuit, openWindow, userDataDir } from "./shell-electrobun.ts"

const channel = openWindow()

const edges = Layer.mergeAll(
  Layer.succeed(Shell, { chooseFolder: Effect.promise(chooseFolder) }),
  VaultWatcherLive,
  NativeIdentityLive,
  RekordboxReaderLive,
  BeatportLive.pipe(Layer.provide(SecretsLive)),
  SpotifyLive.pipe(Layer.provide(SecretsLive)),
  // MUSE_STATE_FILE points a development run at a throwaway vault.
  machineStateLayer(process.env.MUSE_STATE_FILE ?? join(userDataDir(), "machine.json")).pipe(
    Layer.provideMerge(MuseFsLive),
  ),
)

const runtime = ManagedRuntime.make(
  RpcServer.layer(MuseRpcs).pipe(
    Layer.provide(MuseServerLayer),
    Layer.provide(edges),
    Layer.provide(serverProtocol(channel)),
  ),
)

onBeforeQuit(() => runtime.dispose())
runtime.context().catch((cause) => {
  console.error("Muse could not start", cause)
  process.exit(1)
})
