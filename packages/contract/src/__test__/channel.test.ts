import { expect, it } from "@effect/vitest"
import { Effect, Fiber, Layer, Ref, Schema, Stream } from "effect"
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc"

import { clientProtocol, serverProtocol, type TextChannel } from "../channel.ts"

class Refused extends Schema.TaggedError<Refused>()("Refused", { why: Schema.String }) {}

const TestRpcs = RpcGroup.make(
  Rpc.make("Double", { payload: { n: Schema.Number }, success: Schema.Number, error: Refused }),
  Rpc.make("Reverse", { payload: { bytes: Schema.Uint8Array }, success: Schema.Uint8Array }),
  Rpc.make("Forever", { success: Schema.Number, stream: true }),
)

/** Two ends of an in-memory channel. Delivery is asynchronous, as it is in a real shell. */
const channelPair = (): { server: TextChannel; client: TextChannel } => {
  const listeners = { server: new Set<(text: string) => void>(), client: new Set<(text: string) => void>() }
  const end = (mine: keyof typeof listeners, theirs: keyof typeof listeners): TextChannel => ({
    send: (text) => queueMicrotask(() => listeners[theirs].forEach((listen) => listen(text))),
    subscribe: (listen) => {
      listeners[mine].add(listen)
      return () => listeners[mine].delete(listen)
    },
  })
  return { server: end("server", "client"), client: end("client", "server") }
}

const serve = (channel: TextChannel, openStreams: Ref.Ref<number>) =>
  RpcServer.layer(TestRpcs).pipe(
    Layer.provide(
      TestRpcs.toLayer({
        Double: ({ n }) => (n < 0 ? Effect.fail(new Refused({ why: "negative" })) : Effect.succeed(n * 2)),
        Reverse: ({ bytes }) => Effect.succeed(Uint8Array.from(bytes).reverse()),
        Forever: () =>
          Stream.concat(Stream.make(1, 2, 3), Stream.never).pipe(
            Stream.onStart(Ref.update(openStreams, (n) => n + 1)),
            Stream.ensuring(Ref.update(openStreams, (n) => n - 1)),
          ),
      }),
    ),
    Layer.provide(serverProtocol(channel)),
  )

const until = (check: Effect.Effect<boolean>) =>
  Effect.gen(function* () {
    while (!(yield* check)) yield* Effect.sleep("5 millis")
  }).pipe(Effect.timeout("2 seconds"))

const connect = (channel: TextChannel, session: string) =>
  Effect.gen(function* () {
    const protocol = yield* Layer.build(clientProtocol(channel, session))
    return yield* RpcClient.make(TestRpcs).pipe(Effect.provideContext(protocol))
  })

it.live("carries results, typed errors and streams", () =>
  Effect.gen(function* () {
    const channels = channelPair()
    yield* Layer.build(serve(channels.server, yield* Ref.make(0)))
    const client = yield* connect(channels.client, "page-1")

    expect(yield* client.Double({ n: 21 })).toBe(42)
    const refused = yield* Effect.flip(client.Double({ n: -1 }))
    expect(refused).toMatchObject({ _tag: "Refused", why: "negative" })
    expect(yield* client.Forever().pipe(Stream.take(3), Stream.runCollect)).toEqual([1, 2, 3])
  }).pipe(Effect.scoped),
)

it.live("carries bytes both ways", () =>
  Effect.gen(function* () {
    const channels = channelPair()
    yield* Layer.build(serve(channels.server, yield* Ref.make(0)))
    const client = yield* connect(channels.client, "page-1")
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i)
    const back = yield* client.Reverse({ bytes })
    expect(Buffer.from(back).equals(Buffer.from(Uint8Array.from(bytes).reverse()))).toBe(true)
  }).pipe(Effect.scoped),
)

it.live("a reloaded page drops the streams of the page before it", () =>
  Effect.gen(function* () {
    const channels = channelPair()
    const open = yield* Ref.make(0)
    yield* Layer.build(serve(channels.server, open))

    const before = yield* connect(channels.client, "page-1")
    const stream = yield* before.Forever().pipe(Stream.runDrain, Effect.forkChild)
    yield* until(Effect.map(Ref.get(open), (n) => n === 1))

    const after = yield* connect(channels.client, "page-2")
    expect(yield* after.Double({ n: 4 })).toBe(8)
    yield* until(Effect.map(Ref.get(open), (n) => n === 0))
    yield* Fiber.interrupt(stream)
  }).pipe(Effect.scoped),
)

it.live("ignores text that is not a frame", () =>
  Effect.gen(function* () {
    const channels = channelPair()
    yield* Layer.build(serve(channels.server, yield* Ref.make(0)))
    const client = yield* connect(channels.client, "page-1")
    for (const text of ["not json", "null", "{}", '"hi"']) channels.client.send(text)
    expect(yield* client.Double({ n: 1 })).toBe(2)
  }).pipe(Effect.scoped),
)
