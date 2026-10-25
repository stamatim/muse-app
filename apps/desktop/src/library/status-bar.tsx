import { Button } from "../components/ui/button.tsx"
import { ProgressBar } from "../components/ui/progress.tsx"
import { HStack } from "../components/ui/stack.tsx"
import { Txt } from "../components/ui/txt.tsx"
import { statusAnnounce } from "../empty-copy.ts"
import { EDGE_INSET } from "../layout.ts"
import { statusFromToasts, type Toast } from "../toast-queue.ts"
import { measure } from "../theme.ts"

export function StatusBar({
  error,
  status,
  toasts,
  busy,
  progress,
  onCancel,
  onDismiss,
}: {
  error: string | null
  status: string
  toasts: Toast[]
  busy: boolean
  progress: { done: number; total: number }
  onCancel: () => void
  onDismiss: () => void
}) {
  return (
    <HStack
      gap="sm"
      role="status"
      aria-label={statusAnnounce(error, statusFromToasts(toasts), status)}
      style={{
        height: measure.status,
        minHeight: measure.status,
        paddingLeft: EDGE_INSET,
        paddingRight: EDGE_INSET,
      }}
    >
      {/* Busy reads from the progress bar and Cancel, not a pulse: nothing here moves on its own. */}
      <Txt tone={error ? "foreground" : "muted"} size="caption" truncate style={{ flexGrow: 1, minWidth: 0 }}>
        {statusAnnounce(error, statusFromToasts(toasts), status)}
      </Txt>
      {busy ? <ProgressBar done={progress.done} total={progress.total} /> : null}
      {busy ? (
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      ) : null}
      {error ? (
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      ) : null}
    </HStack>
  )
}
