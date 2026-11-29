/**
 * Effect RPC over any two-way text channel. The shell adapter supplies the channel,
 * so neither the UI nor the domain knows which shell carries the messages.
 */
import { Effect, Layer, Queue } from "effect"
import { RpcClient, RpcSerialization, RpcServer } from "effect/rpc"
import type { FromClientEncoded, FromServerEncoded } from "effect/rpc/RpcMessage"

export type TextChannel = {
  send(text: string): void
  /** Returns an unsubscribe function. */
  subscribe(onText: (text: string) => void): () => void
}

/** `session` is new for every page load, so a reload drops the streams of the page before it. */
type Frame<A> = { readonly session: string; readonly message: A }

const { codecFor } = RpcSerialization.json

const parseFrame = <A>(text: string): Frame<A> | null => {
  try {
    const frame = JSON.parse(text) as Partial<Frame<A>> | null
    return typeof frame?.session === "string" && frame.message ? (frame as Frame<A>) : null
  } catch {
    return null
  }
}

const messages = <A>(channel: TextChannel) =>
  Effect.gen(function* () {
    const queue = yield* Queue.unbounded<Frame<A>>()
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        channel.subscribe((text) => {
          const frame = parseFrame<A>(text)
          if (frame) Queue.offerUnsafe(queue, frame)
        }),
      ),
      (unsubscribe) => Effect.sync(unsubscribe),
    )
    return queue
  })

const post = <A>(channel: TextChannel, frame: Frame<A>) => Effect.sync(() => channel.send(JSON.stringify(frame)))

export const serverProtocol = (channel: TextChannel) =>
  Layer.effect(RpcServer.Protocol)(
    RpcServer.Protocol.make(
      Effect.fnUntraced(function* (writeRequest) {
        const incoming = yield* messages<FromClientEncoded>(channel)
        const disconnects = yield* Queue.unbounded<number>()
        let nextId = 0
        let current: { readonly id: number; readonly session: string } | null = null

        yield* Queue.take(incoming).pipe(
          Effect.flatMap(({ session, message }) =>
            Effect.gen(function* () {
              if (current?.session !== session) {
                if (current) yield* Queue.offer(disconnects, current.id)
                current = { id: nextId++, session }
              }
              yield* writeRequest(current.id, message)
            }),
          ),
          Effect.forever,
          Effect.forkScoped,
        )

        return {
          disconnects,
          send: (clientId: number, message: FromServerEncoded) =>
            current?.id === clientId ? post(channel, { session: current.session, message }) : Effect.void,
          end: () => Effect.void,
          clientIds: Effect.sync((): ReadonlySet<number> => new Set(current ? [current.id] : [])),
          initialMessage: Effect.succeedNone,
          supportsAck: true,
          supportsTransferables: false,
          supportsSpanPropagation: false,
          supportsNotifications: true,
          codecFor,
        }
      }),
    ),
  )

export const clientProtocol = (channel: TextChannel, session: string = crypto.randomUUID()) =>
  Layer.effect(RpcClient.Protocol)(
    RpcClient.Protocol.make(
      Effect.fnUntraced(function* (writeResponse, clientIds) {
        const incoming = yield* messages<FromServerEncoded>(channel)
        const requestOwner = new Map<string | number, number>()

        yield* Queue.take(incoming).pipe(
          Effect.flatMap((frame) => {
            if (frame.session !== session) return Effect.void
            const message = frame.message
            const owner = "requestId" in message ? requestOwner.get(message.requestId) : undefined
            if (message._tag === "Exit") requestOwner.delete(message.requestId)
            return owner === undefined
              ? Effect.forEach(clientIds, (id) => writeResponse(id, message), { discard: true })
              : writeResponse(owner, message)
          }),
          Effect.forever,
          Effect.forkScoped,
        )

        return {
          send: (clientId: number, message: FromClientEncoded) => {
            if (message._tag === "Request") requestOwner.set(message.id, clientId)
            return post(channel, { session, message })
          },
          supportsAck: true,
          supportsTransferables: false,
          codecFor,
        }
      }),
    ),
  )
