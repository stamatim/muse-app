import { a11y } from "../../a11y.ts"
import { useChromeFocus } from "../../chrome-focus.ts"
import { hitBox } from "../../hit.ts"
import { color, fill, measure } from "../../theme.ts"

/** Arrow-key resize step. Matches the 4px grid at a size you can see move. */
export const RESIZE_KEY_STEP = 16

/**
 * Splitter between panes. Focusable when `onStep` is given: Left / Right step the edge by
 * `RESIZE_KEY_STEP` in screen direction, so resizing has a keyboard and a no-drag path
 * (WCAG 2.1.1, 2.5.7).
 */
export function ResizeHandle({
  label,
  onDragStart,
  onStep,
}: {
  label: string
  onDragStart: (x: number) => void
  /** Screen-direction pixels: negative moves the edge left. */
  onStep?: (deltaX: number) => void
}) {
  const chrome = useChromeFocus()
  return (
    <div
      {...a11y({ role: "separator", "aria-label": label })}
      testId={label}
      tabIndex={onStep ? 0 : undefined}
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "left") onStep?.(-RESIZE_KEY_STEP)
        else if (key === "right") onStep?.(RESIZE_KEY_STEP)
      }}
      onMouseDown={(event) => {
        if (event.x == null) return
        onDragStart(event.x)
      }}
      style={{
        ...hitBox,
        width: measure.resize,
        height: "100%",
        flexShrink: 0,
        cursor: "default",
        // The strip is the focus ring while it holds keyboard focus.
        backgroundColor: chrome.ring ? color.ring : fill.rowIdle,
        hover: { backgroundColor: chrome.ring ? color.ring : fill.selection },
      }}
    />
  )
}
