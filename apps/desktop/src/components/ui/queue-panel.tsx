import { useState } from "react"
import { trackArtistLine, trackTitle, type TrackRecord } from "@muse/domain"

import { a11y, isActivateKey } from "../../a11y.ts"
import { useChromeFocus } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { hitBox } from "../../hit.ts"
import { GAP } from "../../layout.ts"
import { color, measure, radius, stroke } from "../../theme.ts"
import { Button } from "./button.tsx"
import { Divider } from "./divider.tsx"
import { IconButton } from "./icon-button.tsx"
import { HStack, Spacer, VStack } from "./stack.tsx"
import { Txt } from "./txt.tsx"

const QUEUE_WINDOW = 24

export function QueuePanel({
  now,
  upcoming,
  lookup,
  onPlayIndex,
  onMove,
  onRemove,
  onClear,
}: {
  now: TrackRecord | null
  upcoming: string[]
  lookup: (path: string) => TrackRecord | null
  onPlayIndex?: (index: number) => void
  onMove: (index: number, delta: number) => void
  onRemove: (index: number) => void
  onClear: () => void
}) {
  const [listStart, setListStart] = useState(0)
  const end = Math.min(upcoming.length, listStart + QUEUE_WINDOW)
  return (
    <VStack
      testId="queue-panel"
      gap="sm"
      role="list"
      aria-label="Play queue"
      style={{ width: "100%", flexGrow: 1, minHeight: 0 }}
    >
      <HStack gap="sm">
        <Txt size="caption" weight="semibold">
          Now playing
        </Txt>
        <Spacer />
        {upcoming.length > 0 ? (
          <Button size="sm" variant="ghost" onClick={onClear}>
            Clear
          </Button>
        ) : null}
      </HStack>
      <Txt size="body" weight="medium" truncate>
        {now ? trackTitle(now) : "Nothing playing"}
      </Txt>
      {now ? (
        <Txt tone="muted" size="micro" truncate>
          {trackArtistLine(now) || "Unknown artist"}
        </Txt>
      ) : null}

      <Txt size="caption" weight="semibold" style={{ paddingTop: GAP.sm }}>
        {upcoming.length > 0 ? `Next up · ${upcoming.length}` : "Next up"}
      </Txt>
      {upcoming.length === 0 ? (
        <Txt tone="muted" size="caption">
          The rest of this list plays after the current track. Play Next and Add to Queue land here.
        </Txt>
      ) : (
        <virtual-list
          itemCount={upcoming.length}
          windowStart={listStart}
          estimatedItemHeight={measure.control}
          style={{ flexGrow: 1, minHeight: 0, maxHeight: measure.queueMax, width: "100%" }}
          onVisibleRange={(event) =>
            setListStart(Math.max(0, Math.floor(event.startIndex ?? 0) - QUEUE_WINDOW / 4))
          }
        >
          {upcoming.slice(listStart, end).map((path, offset) => {
            const index = listStart + offset
            const track = lookup(path)
            const title = track ? trackTitle(track) : path.split("/").at(-1) || path
            const artist = track ? trackArtistLine(track) : ""
            return (
              <HStack
                key={`${path}-${index}`}
                role="listitem"
                aria-label={`${title}${artist ? `, ${artist}` : ""}`}
                testId={`queue-item-${index}`}
                gap="xs"
                style={{
                  height: measure.control,
                  minHeight: measure.control,
                  paddingLeft: GAP.sm,
                  paddingRight: GAP.xs,
                  borderRadius: radius.md,
                  backgroundColor: color.card,
                  hover: { backgroundColor: color.accent },
                }}
              >
                <QueueJumpHit title={title} artist={artist} onPlay={() => onPlayIndex?.(index)} />
                <IconButton
                  name="chevronUp"
                  size="sm"
                  label={`Move up ${index + 1}`}
                  disabled={index === 0}
                  onClick={() => onMove(index, -1)}
                />
                <IconButton
                  name="chevronDown"
                  size="sm"
                  label={`Move down ${index + 1}`}
                  disabled={index === upcoming.length - 1}
                  onClick={() => onMove(index, 1)}
                />
                <IconButton name="close" size="sm" label={`Remove ${index + 1}`} onClick={() => onRemove(index)} />
              </HStack>
            )
          })}
        </virtual-list>
      )}
      <Divider />
    </VStack>
  )
}

function QueueJumpHit({
  title,
  artist,
  onPlay,
}: {
  title: string
  artist: string
  onPlay: () => void
}) {
  const chrome = useChromeFocus()
  return (
    <div
      style={{ ...hitBox, flexGrow: 1, minWidth: 0, borderRadius: radius.sm, ...focusBorder(chrome.ring) }}
      {...a11y({ role: "button", "aria-label": `Play ${title}` })}
      tabIndex={0}
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onClick={onPlay}
      onKeyDown={(event) => {
        if (isActivateKey(event.key ?? event.keyChar ?? "")) onPlay()
      }}
    >
      <VStack gap="none" style={{ gap: stroke.hairline }}>
        <Txt size="body" truncate>
          {title}
        </Txt>
        {artist ? (
          <Txt tone="muted" size="micro" truncate>
            {artist}
          </Txt>
        ) : null}
      </VStack>
    </div>
  )
}
