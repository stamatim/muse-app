/**
 * The shell adapter: the only main-process file that knows about Electrobun (ADR-0017).
 * Moving to another shell means rewriting this file and `view/channel-electrobun.ts`.
 */
import Electrobun, { ApplicationMenu, BrowserView, BrowserWindow, type RPCSchema, Utils } from "electrobun/main"
import type { TextChannel } from "@muse/contract/channel"

/** Muse's own RPC runs over this: plain text, both ways. */
export type WireRPC = {
  bun: RPCSchema<{ requests: {}; messages: { wire: { text: string } } }>
  webview: RPCSchema<{ requests: {}; messages: { wire: { text: string }; undo: {} } }>
}

export const userDataDir = (): string => Utils.paths.userData

export const chooseFolder = async (): Promise<string | null> => {
  const [path] = await Utils.openFileDialog({
    canChooseFiles: false,
    canChooseDirectory: true,
    allowsMultipleSelection: false,
  })
  return path || null
}

const UNDO = "undo"

const setMenu = () =>
  ApplicationMenu.setApplicationMenu([
    {
      label: "Muse",
      submenu: [
        { role: "about" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "showAll" },
        { type: "separator" },
        { role: "quit", accelerator: "q" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        // Not the native undo, which only knows about text.
        { label: "Undo", action: UNDO, accelerator: "z" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "close" }] },
  ])

/** Opens the window and returns the text channel to the page in it. */
export const openWindow = (): TextChannel => {
  const listeners = new Set<(text: string) => void>()
  // The page can be ready before the domain is. What it says until then is kept.
  let early: string[] = []
  const receive = (text: string) => {
    if (listeners.size === 0) early.push(text)
    else listeners.forEach((listen) => listen(text))
  }
  const rpc = BrowserView.defineRPC<WireRPC>({
    handlers: { requests: {}, messages: { wire: ({ text }) => receive(text) } },
  })
  const channel: TextChannel = {
    send: (text) => void rpc.send.wire({ text }),
    subscribe: (listen) => {
      listeners.add(listen)
      const kept = early
      early = []
      kept.forEach(listen)
      return () => listeners.delete(listen)
    },
  }
  setMenu()
  Electrobun.events.on("application-menu-clicked", (event: { data?: { action?: string } }) => {
    if (event.data?.action === UNDO) rpc.send.undo({})
  })
  new BrowserWindow({
    title: "Muse",
    url: "views://main/index.html",
    frame: { width: 1180, height: 760, x: 160, y: 120 },
    titleBarStyle: "hiddenInset",
    // The page can reach the vault, so it must never navigate away from the bundled files.
    navigationRules: "^*,views://*",
    rpc,
  })
  return channel
}

/** Gives the domain a chance to finish before the app goes away. */
export const onBeforeQuit = (stop: () => Promise<void>): void => {
  let stopped = false
  Electrobun.events.on("before-quit", (event: { response?: { allow: boolean } }) => {
    if (stopped) return
    event.response = { allow: false }
    void stop().finally(() => {
      stopped = true
      Utils.quit()
    })
  })
}
