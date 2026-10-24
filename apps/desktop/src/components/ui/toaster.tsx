import { motion as Motion } from "@gpuix/react"

import { capturePointer, hitBox } from "../../hit.ts"
import { GAP } from "../../layout.ts"
import { PLAYER_STACK } from "../../player-chrome.ts"
import { overlayEnter, prefersReducedMotion } from "../../press-paint.ts"
import { dismissToast, pauseToasts, resumeToasts, type Toast } from "../../toast-queue.ts"
import { a11y, isActivateKey } from "../../a11y.ts"
import { color, fill, measure, motion, radius, stroke } from "../../theme.ts"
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
        ...capturePointer,
        position: "absolute",
        right: measure.toastOffset,
        bottom: PLAYER_STACK + measure.status + GAP.md,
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
            backgroundColor: fill.raised,
            borderWidth: stroke.hairline,
            borderColor: toast.kind === "error" ? color.destructive : color.border,
          }}
        >
          <VStack gap="none" grow style={{ gap: 2 }}>
            {/* Wrap, never truncate: error toasts end in the recovery step, the part an ellipsis would cut. */}
            <Txt size="body" weight="medium">
              {toast.title}
            </Txt>
            {toast.detail ? (
              <Txt tone="muted" size="caption">
                {toast.detail}
              </Txt>
            ) : null}
            {toast.action ? (
              <div
                {...a11y({ role: "button", "aria-label": toast.action.label })}
                testId={`toast-action-${toast.action.id}`}
                tabIndex={0}
                onClick={() => onAction(toast)}
                onKeyDown={(event) => {
                  if (isActivateKey(event.key ?? event.keyChar ?? "")) onAction(toast)
                }}
                style={{
                  ...hitBox,
                  alignSelf: "flex-start",
                  paddingTop: GAP.xs,
                  cursor: "default",
                  hover: { opacity: motion.hoverOpacity },
                }}
              >
                <Txt tone="primary" size="caption" weight="medium">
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
