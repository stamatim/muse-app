import { trackArtistLine, trackTitle, type TrackRecord } from "@muse/domain"

import { color, measure, radius, space, stroke } from "../../theme.ts"
import { Button } from "./button.tsx"
import { IconButton } from "./icon-button.tsx"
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
    <div
      testId="queue-panel"
      style={{
        width: "100%",
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        gap: space[2],
      }}
    >
      <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: space[2] }}>
        <Txt size="caption" weight="semibold" style={{ flexGrow: 1 }}>
          Now playing
        </Txt>
        {upcoming.length > 0 ? (
          <Button size="sm" variant="ghost" onClick={onClear}>
            Clear
          </Button>
        ) : null}
      </div>
      <Txt size="body" weight="medium" truncate>
        {now ? trackTitle(now) : "Nothing playing"}
      </Txt>
      {now ? (
        <Txt tone="tertiary" size="micro" truncate>
          {trackArtistLine(now) || "Unknown artist"}
        </Txt>
      ) : null}

      <Txt size="caption" weight="semibold" style={{ paddingTop: space[2] }}>
        Next up
      </Txt>
      {upcoming.length === 0 ? (
        <Txt tone="tertiary" size="caption">
          The rest of this list plays after the current track. Play Next and Add to Queue land here.
        </Txt>
      ) : (
        <div
          style={{
            maxHeight: 240,
            overflow: "scroll",
            display: "flex",
            flexDirection: "column",
            gap: space[1],
          }}
        >
        {upcoming.map((path, index) => {
          const track = lookup(path)
          const title = track ? trackTitle(track) : path.split("/").at(-1) || path
          const artist = track ? trackArtistLine(track) : ""
          return (
            <div
              key={`${path}-${index}`}
              testId={`queue-item-${index}`}
              style={{
                height: measure.control,
                minHeight: measure.control,
                paddingLeft: space[2],
                paddingRight: space[1],
                borderRadius: radius.md,
                display: "flex",
                flexDirection: "row",
                alignItems: "center",
                gap: space[1],
                hover: { backgroundColor: color.overlay },
              }}
            >
              <div
                style={{ flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}
                onClick={() => onPlayIndex?.(index)}
              >
                <Txt size="body" truncate>
                  {title}
                </Txt>
                {artist ? (
                  <Txt tone="tertiary" size="micro" truncate>
                    {artist}
                  </Txt>
                ) : null}
              </div>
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
            </div>
          )
        })}
        </div>
      )}
      <div style={{ height: stroke.hairline, backgroundColor: color.border, flexShrink: 0 }} />
    </div>
  )
}
