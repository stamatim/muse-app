import { dismissToast, pauseToasts, resumeToasts, type Toast } from "../../toast-queue.ts"
import { color, measure, motion, radius, space, stroke } from "../../theme.ts"
import { IconButton } from "./icon-button.tsx"
import { Txt } from "./txt.tsx"

export function Toaster({
  toasts,
  onChange,
  onAction,
}: {
  toasts: Toast[]
  onChange: (next: Toast[]) => void
  onAction: (toast: Toast) => void
}) {
  if (toasts.length === 0) return null
  return (
    <div
      testId="toaster"
      onMouseEnter={() => onChange(pauseToasts(toasts))}
      onMouseLeave={() => onChange(resumeToasts(toasts))}
      style={{
        position: "absolute",
        right: measure.toastOffset,
        bottom: measure.player + measure.playerWrap + measure.status + space[3],
        width: measure.toast,
        display: "flex",
        flexDirection: "column",
        gap: space[2],
      }}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          testId={`toast-${toast.kind}`}
          style={{
            paddingTop: space[3],
            paddingBottom: space[3],
            paddingLeft: space[3],
            paddingRight: space[2],
            borderRadius: radius.md,
            backgroundColor: color.raised,
            borderWidth: stroke.hairline,
            borderColor: toast.kind === "error" ? color.borderStrong : color.border,
            display: "flex",
            flexDirection: "row",
            alignItems: "flex-start",
            gap: space[2],
          }}
        >
          <div style={{ flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
            <Txt size="body" weight="medium" truncate>
              {toast.title}
            </Txt>
            {toast.detail ? (
              <Txt tone="tertiary" size="caption" truncate>
                {toast.detail}
              </Txt>
            ) : null}
            {toast.action ? (
              <div
                testId={`toast-action-${toast.action.id}`}
                tabIndex={0}
                onClick={() => onAction(toast)}
                onKeyDown={(event) => {
                  const key = (event.key ?? event.keyChar ?? "").toLowerCase()
                  if (key === "enter") onAction(toast)
                }}
                style={{
                  alignSelf: "flex-start",
                  paddingTop: space[1],
                  cursor: "default",
                  hover: { opacity: motion.hoverOpacity },
                }}
              >
                <Txt tone="accent" size="caption" weight="medium">
                  {toast.action.label}
                </Txt>
              </div>
            ) : null}
          </div>
          <IconButton
            name="close"
            size="sm"
            label="Dismiss notification"
            onClick={() => onChange(dismissToast(toasts, toast.id))}
          />
        </div>
      ))}
    </div>
  )
}
