import { useChromeFocus } from "../../chrome-focus.ts"
import { color, measure } from "../../theme.ts"

/** Arrow-key resize step. Matches the 4px grid at a size you can see move. */
export const RESIZE_KEY_STEP = 16

/**
 * Splitter hit strip. It floats over the inside of the pane it resizes (`edge` is the
 * pane side it sits on) so it takes no layout width and leaves no gap between panes.
 * Render it as the pane wrapper's last child so it paints above the pane's fills.
 *
 * Focusable: Left / Right step the edge by `RESIZE_KEY_STEP` in screen direction, so
 * resizing has a keyboard and a no-drag path (WCAG 2.1.1, 2.5.7).
 */
export function ResizeHandle({
  label,
  edge,
  onDragStart,
  onStep,
}: {
  label: string
  edge: "left" | "right"
  onDragStart: (x: number) => void
  /** Screen-direction pixels: negative moves the edge left. */
  onStep?: (deltaX: number) => void
}) {
  const chrome = useChromeFocus()
  return (
    <div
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
        position: "absolute",
        top: 0,
        [edge]: 0,
        width: measure.resize,
        height: "100%",
        // Splitters are the one place the desktop guides want a resize cursor.
        cursor: "col-resize",
        // The strip is the focus ring: a 6px accent bar reads at 4.98:1 on the canvas.
        backgroundColor: chrome.ring ? color.accent : "transparent",
        hover: { backgroundColor: chrome.ring ? color.accent : color.accentMuted },
      }}
    />
  )
}
