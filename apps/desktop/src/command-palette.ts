/** Command-palette catalog and filtering. Port of ElevenLabs / cmdk Command. */

export type PaletteGroup = "Go" | "Library" | "Playback" | "Track"

export type PaletteCommand = {
  id: string
  group: PaletteGroup
  title: string
  hint?: string
  keywords?: string[]
  enabled?: boolean
}

export type PaletteContext = {
  hasSession: boolean
  busy: boolean
  inspectorOpen: boolean
  playing: boolean
  shuffle?: boolean
  inboxCount: number
  selectedCount: number
  selectedPlayable: boolean
  canQueue: boolean
  canProcess: boolean
  canDjOn: boolean
  canDjOff: boolean
  canCold: boolean
}

export const matchesQuery = (command: PaletteCommand, query: string): boolean => {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const hay = [command.title, command.group, command.hint ?? "", ...(command.keywords ?? [])]
    .join(" ")
    .toLowerCase()
  return q.split(/\s+/).every((token) => hay.includes(token))
}

export const filterCommands = (commands: readonly PaletteCommand[], query: string): PaletteCommand[] =>
  commands.filter((command) => command.enabled !== false && matchesQuery(command, query))

export const groupCommands = (
  commands: readonly PaletteCommand[],
): { group: PaletteGroup; items: PaletteCommand[] }[] => {
  const order: PaletteGroup[] = ["Go", "Library", "Playback", "Track"]
  const map = new Map<PaletteGroup, PaletteCommand[]>()
  for (const command of commands) {
    const list = map.get(command.group) ?? []
    list.push(command)
    map.set(command.group, list)
  }
  return order
    .filter((group) => (map.get(group)?.length ?? 0) > 0)
    .map((group) => ({ group, items: map.get(group) ?? [] }))
}

export const stepIndex = (index: number, count: number, delta: number): number => {
  if (count <= 0) return 0
  return (((index + delta) % count) + count) % count
}

export const clampIndex = (index: number, count: number): number => {
  if (count <= 0) return 0
  return Math.min(count - 1, Math.max(0, index))
}

export type PaletteKey = { type: "move"; delta: number } | { type: "run" } | { type: "dismiss" }

export const interpretPaletteKey = (key: string): PaletteKey | null => {
  const k = key.toLowerCase()
  if (k === "up") return { type: "move", delta: -1 }
  if (k === "down") return { type: "move", delta: 1 }
  if (k === "enter") return { type: "run" }
  if (k === "escape") return { type: "dismiss" }
  return null
}

export const buildPaletteCommands = (ctx: PaletteContext): PaletteCommand[] => [
  { id: "go-inbox", group: "Go", title: "Inbox", keywords: ["room", "queue"] },
  { id: "go-collection", group: "Go", title: "Collection", keywords: ["room", "library"] },
  { id: "go-dj", group: "Go", title: "DJ library", keywords: ["room", "rekordbox"] },
  { id: "go-cold", group: "Go", title: "Cold storage", keywords: ["room", "losers"] },
  { id: "go-settings", group: "Go", title: "Settings", keywords: ["folders", "fields"] },
  {
    id: "lib-rebuild",
    group: "Library",
    title: "Rebuild index",
    enabled: ctx.hasSession && !ctx.busy,
    keywords: ["scan"],
  },
  {
    id: "lib-identify",
    group: "Library",
    title: "Identify inbox",
    enabled: ctx.hasSession && !ctx.busy && ctx.inboxCount > 0,
    keywords: ["keepers"],
  },
  {
    id: "lib-cancel",
    group: "Library",
    title: "Cancel job",
    enabled: ctx.busy,
    keywords: ["stop", "abort"],
  },
  {
    id: "play-toggle",
    group: "Playback",
    title: ctx.playing ? "Pause" : "Play",
    keywords: ["space"],
  },
  {
    id: "toggle-inspector",
    group: "Playback",
    title: ctx.inspectorOpen ? "Hide inspector" : "Show inspector",
    hint: "⌘I",
    keywords: ["metadata", "panel"],
  },
  {
    id: "toggle-now-playing",
    group: "Playback",
    title: "Now playing",
    enabled: ctx.hasSession,
    keywords: ["cover", "visualizer", "expand", "queue"],
  },
  {
    id: "queue-next",
    group: "Playback",
    title: "Next track",
    hint: "⌘→",
    keywords: ["skip", "queue"],
  },
  {
    id: "queue-prev",
    group: "Playback",
    title: "Previous track",
    hint: "⌘←",
    keywords: ["skip", "queue"],
  },
  {
    id: "queue-shuffle",
    group: "Playback",
    title: ctx.shuffle ? "Turn shuffle off" : "Turn shuffle on",
    keywords: ["random"],
  },
  {
    id: "queue-repeat",
    group: "Playback",
    title: "Cycle repeat",
    keywords: ["loop"],
  },
  {
    id: "queue-clear",
    group: "Playback",
    title: "Clear queue",
    keywords: ["next"],
  },
  {
    id: "track-play",
    group: "Track",
    title: "Play selected",
    enabled: ctx.selectedPlayable,
  },
  {
    id: "track-play-next",
    group: "Track",
    title: "Play next",
    enabled: ctx.canQueue,
  },
  {
    id: "track-add-queue",
    group: "Track",
    title: "Add to queue",
    enabled: ctx.canQueue,
  },
  {
    id: "track-reveal",
    group: "Track",
    title: "Reveal in Finder",
    enabled: ctx.selectedCount === 1,
  },
  {
    id: "track-copy",
    group: "Track",
    title: "Copy path",
    enabled: ctx.selectedCount === 1,
  },
  {
    id: "track-identify",
    group: "Track",
    title: "Identify selected",
    enabled: ctx.hasSession && ctx.selectedCount > 0 && !ctx.busy,
  },
  {
    id: "track-process",
    group: "Track",
    title: "Mark processed",
    enabled: ctx.canProcess && !ctx.busy,
  },
  {
    id: "track-dj-on",
    group: "Track",
    title: "Add to DJ library",
    enabled: ctx.canDjOn && !ctx.busy,
  },
  {
    id: "track-dj-off",
    group: "Track",
    title: "Remove from DJ library",
    enabled: ctx.canDjOff && !ctx.busy,
  },
  {
    id: "track-cold",
    group: "Track",
    title: "Move to cold storage",
    enabled: ctx.canCold && !ctx.busy,
  },
  {
    id: "track-trash",
    group: "Track",
    title: "Move to Trash…",
    enabled: ctx.selectedCount > 0 && !ctx.busy,
  },
]

/**
 * Scroll offset (gpuix convention: 0 or negative y) that keeps a row inside the
 * viewport. `row` and `view` are window-space [top, height]. Returns null when the
 * row is already fully visible.
 */
export const revealScrollY = (
  currentY: number,
  row: { top: number; height: number },
  view: { top: number; height: number },
): number | null => {
  const below = row.top + row.height - (view.top + view.height)
  if (below > 0) return currentY - below
  const above = view.top - row.top
  if (above > 0) return Math.min(0, currentY + above)
  return null
}
