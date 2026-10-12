import { motion as Motion } from "@gpuix/react"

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
        bottom: measure.player + measure.playerWrap + measure.status + GAP.md,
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
                role="button"
                aria-label={toast.action.label}
                tabIndex={0}
                onClick={() => onAction(toast)}
                onKeyDown={(event) => {
                  const key = (event.key ?? event.keyChar ?? "").toLowerCase()
                  if (key === "enter" || key === "space" || key === " ") onAction(toast)
                }}
                style={{
                  alignSelf: "flex-start",
                  paddingTop: GAP.xs,
                  cursor: "default",
                  hover: { opacity: motion.hoverOpacity },
                }}
              >
                <Txt tone="accent" size="caption" weight="medium">
                  {toast.action.label}
                </Txt>
              </div>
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
