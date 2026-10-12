export type ToastKind = "success" | "info" | "error"

export type ToastAction = {
  label: string
  id: string
}

export type Toast = {
  id: string
  kind: ToastKind
  title: string
  detail?: string
  action?: ToastAction
  createdAt: number
  /** Auto-dismiss after this many ms. `null` stays until dismissed. */
  durationMs: number | null
  paused: boolean
  remainingMs: number | null
}

export type ToastInput = {
  kind?: ToastKind
  title: string
  detail?: string
  action?: ToastAction
  durationMs?: number | null
}

export const TOAST_SUCCESS_MS = 4000
export const TOAST_INFO_MS = 4000
export const TOAST_MAX = 3

const nextId = (now: number, salt: number): string => `toast-${now}-${salt}`

/** Errors and undo stay until dismissed (better-accessibility 2.2.2). */
export const defaultDuration = (kind: ToastKind, hasAction: boolean): number | null => {
  if (hasAction || kind === "error") return null
  return kind === "info" ? TOAST_INFO_MS : TOAST_SUCCESS_MS
}

export const pushToast = (queue: Toast[], input: ToastInput, now = Date.now()): Toast[] => {
  const kind = input.kind ?? "info"
  const durationMs =
    input.durationMs === undefined ? defaultDuration(kind, Boolean(input.action)) : input.durationMs
  const toast: Toast = {
    id: nextId(now, queue.length),
    kind,
    title: input.title,
    detail: input.detail,
    action: input.action,
    createdAt: now,
    durationMs,
    paused: false,
    remainingMs: durationMs,
  }
  return [...queue, toast].slice(-TOAST_MAX)
}

export const dismissToast = (queue: Toast[], id: string): Toast[] => queue.filter((item) => item.id !== id)

export const dismissTopToast = (queue: Toast[]): Toast[] => (queue.length ? queue.slice(0, -1) : queue)

export const pauseToasts = (queue: Toast[], now = Date.now()): Toast[] =>
  queue.map((item) => {
    if (item.paused || item.durationMs == null || item.remainingMs == null) return item
    const elapsed = now - item.createdAt
    return { ...item, paused: true, remainingMs: Math.max(0, item.durationMs - elapsed) }
  })

export const resumeToasts = (queue: Toast[], now = Date.now()): Toast[] =>
  queue.map((item) => {
    if (!item.paused || item.remainingMs == null) return item
    return {
      ...item,
      paused: false,
      createdAt: now,
      durationMs: item.remainingMs,
    }
  })

export const expireToasts = (queue: Toast[], now = Date.now()): Toast[] =>
  queue.filter((item) => {
    if (item.paused || item.durationMs == null) return true
    return now - item.createdAt < item.durationMs
  })

export const topToast = (queue: Toast[]): Toast | null => queue[queue.length - 1] ?? null

export const statusFromToasts = (queue: Toast[]): string | null => {
  const top = topToast(queue)
  if (!top) return null
  return top.detail ? `${top.title} · ${top.detail}` : top.title
}
