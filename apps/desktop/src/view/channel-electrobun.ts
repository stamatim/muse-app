/** The view's half of the shell adapter: the only view file that knows about Electrobun. */
import { Electroview } from "electrobun/view"
import type { TextChannel } from "@muse/contract/channel"

import type { WireRPC } from "../main/shell-electrobun.ts"

const listeners = new Set<(text: string) => void>()

const rpc = Electroview.defineRPC<WireRPC>({
  handlers: { requests: {}, messages: { wire: ({ text }) => listeners.forEach((listen) => listen(text)) } },
})

new Electroview({ rpc })

export const channel: TextChannel = {
  send: (text) => void rpc.send.wire({ text }),
  subscribe: (listen) => {
    listeners.add(listen)
    return () => listeners.delete(listen)
  },
}
