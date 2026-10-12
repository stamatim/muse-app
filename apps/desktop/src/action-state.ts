/** Voice-button-style feedback for a single action (Download, and similar). */

export type ActionPhase = "idle" | "processing" | "success" | "error"

export const nextActionPhase = (
  current: ActionPhase,
  event: "start" | "succeed" | "fail" | "cancel" | "clear",
): ActionPhase => {
  if (event === "start") return "processing"
  if (event === "succeed") return current === "processing" ? "success" : current
  if (event === "fail") return current === "processing" ? "error" : current
  if (event === "cancel" || event === "clear") return "idle"
  return current
}

export const shouldClearFeedback = (phase: ActionPhase, elapsedMs: number, holdMs = 1500): boolean =>
  (phase === "success" || phase === "error") && elapsedMs >= holdMs

export const DOWNLOAD_LABELS: Record<ActionPhase, string> = {
  idle: "Download",
  processing: "Downloading",
  success: "Downloaded",
  error: "Failed",
}

export const actionLabel = (phase: ActionPhase, labels: Record<ActionPhase, string> = DOWNLOAD_LABELS): string =>
  labels[phase]
