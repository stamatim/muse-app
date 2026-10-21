import { motion as Motion } from "@gpuix/react"

import { useChromeFocus } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { GAP } from "../../layout.ts"
import { overlayEnter, prefersReducedMotion } from "../../press-paint.ts"
import { dismissToast, pauseToasts, resumeToasts, type Toast } from "../../toast-queue.ts"
import { color, measure, motion, radius, stroke } from "../../theme.ts"
import { IconButton } from "./icon-button.tsx"
import { HStack, VStack } from "./stack.tsx"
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
  const enter = overlayEnter(prefersReducedMotion())
  return (
    <VStack
      testId="toaster"
      gap="sm"
      onMouseEnter={() => onChange(pauseToasts(toasts))}
      onMouseLeave={() => onChange(resumeToasts(toasts))}
      style={{
        position: "absolute",
        right: measure.toastOffset,
        bottom: measure.player + measure.status + GAP.md,
        width: measure.toast,
      }}
    >
      {toasts.map((toast) => (
        <Motion.div
          key={toast.id}
          initial={enter.initial}
          animate={enter.animate}
          transition={enter.transition}
          style={{ width: "100%" }}
        >
        <HStack
          testId={`toast-${toast.kind}`}
          gap="sm"
          align="start"
          style={{
            paddingTop: GAP.md,
            paddingBottom: GAP.md,
            paddingLeft: GAP.md,
            paddingRight: GAP.sm,
            borderRadius: radius.md,
            backgroundColor: color.raised,
            borderWidth: stroke.hairline,
            borderColor: toast.kind === "error" ? color.borderStrong : color.border,
          }}
        >
          <VStack gap="none" grow style={{ gap: 2 }}>
            {/* Wrap, never truncate: error toasts end in the recovery step, the part an ellipsis would cut. */}
            <Txt size="body" weight="medium">
              {toast.title}
            </Txt>
            {toast.detail ? (
              <Txt tone="tertiary" size="caption">
                {toast.detail}
              </Txt>
            ) : null}
            {toast.action ? (
              <ToastAction
                id={toast.action.id}
                label={toast.action.label}
                onRun={() => {
                  onChange(dismissToast(toasts, toast.id))
                  onAction(toast)
                }}
              />
            ) : null}
          </VStack>
          <IconButton
            name="close"
            size="sm"
            label="Dismiss notification"
            onClick={() => onChange(dismissToast(toasts, toast.id))}
          />
        </HStack>
        </Motion.div>
      ))}
    </VStack>
  )
}

/** Undo-style text action. Runs once, then the toast goes away. */
function ToastAction({ id, label, onRun }: { id: string; label: string; onRun: () => void }) {
  const chrome = useChromeFocus()
  return (
    <div
      testId={`toast-action-${id}`}
      tabIndex={0}
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onClick={onRun}
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "enter") onRun()
      }}
      style={{
        alignSelf: "flex-start",
        marginTop: GAP.xs,
        borderRadius: radius.sm,
        cursor: "default",
        hover: { opacity: motion.hoverOpacity },
        ...focusBorder(chrome.ring),
      }}
    >
      <Txt tone="accent" size="caption" weight="medium">
        {label}
      </Txt>
    </div>
  )
}
