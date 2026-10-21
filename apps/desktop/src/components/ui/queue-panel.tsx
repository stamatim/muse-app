import { trackArtistLine, trackTitle, type TrackRecord } from "@muse/domain"

import { useChromeFocus } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { GAP } from "../../layout.ts"
import { color, measure, radius, stroke } from "../../theme.ts"
import { Button } from "./button.tsx"
import { IconButton } from "./icon-button.tsx"
import { HStack, Spacer, VStack } from "./stack.tsx"
import { Txt } from "./txt.tsx"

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
  return (
    <VStack testId="queue-panel" gap="sm" style={{ width: "100%", flexShrink: 0 }}>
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
        <Txt tone="tertiary" size="micro" truncate>
          {trackArtistLine(now) || "Unknown artist"}
        </Txt>
      ) : null}

      {/* The count is the cue for rows below the card's scroll edge. */}
      <Txt size="caption" weight="semibold" style={{ paddingTop: GAP.sm }}>
        {upcoming.length > 0 ? `Next up · ${upcoming.length}` : "Next up"}
      </Txt>
      {upcoming.length === 0 ? (
        <Txt tone="tertiary" size="caption">
          The rest of this list plays after the current track. Play Next and Add to Queue land here.
        </Txt>
      ) : (
        <VStack gap="xs">
          {upcoming.map((path, index) => {
            const track = lookup(path)
            const title = track ? trackTitle(track) : path.split("/").at(-1) || path
            const artist = track ? trackArtistLine(track) : ""
            return (
              <HStack
                key={`${path}-${index}`}
                testId={`queue-item-${index}`}
                gap="xs"
                style={{
                  height: measure.control,
                  minHeight: measure.control,
                  paddingLeft: GAP.sm,
                  paddingRight: GAP.xs,
                  borderRadius: radius.md,
                  hover: { backgroundColor: color.overlay },
                }}
              >
                <QueueTitle title={title} artist={artist} onPlay={() => onPlayIndex?.(index)} />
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
        </VStack>
      )}
      <div style={{ height: stroke.hairline, backgroundColor: color.border, flexShrink: 0 }} />
    </VStack>
  )
}

/** Click or Enter jumps to this queued track. */
function QueueTitle({ title, artist, onPlay }: { title: string; artist: string; onPlay: () => void }) {
  const chrome = useChromeFocus()
  return (
    <div
      tabIndex={0}
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onClick={onPlay}
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "enter") onPlay()
      }}
      style={{ flexGrow: 1, minWidth: 0, borderRadius: radius.sm, cursor: "default", ...focusBorder(chrome.ring) }}
    >
      <VStack gap="none" style={{ gap: 1 }}>
        <Txt size="body" truncate>
          {title}
        </Txt>
        {artist ? (
          <Txt tone="tertiary" size="micro" truncate>
            {artist}
          </Txt>
        ) : null}
      </VStack>
    </div>
  )
}
