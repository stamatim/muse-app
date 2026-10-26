import {
  formatBpm,
  formatDuration,
  formatKey,
  formatQualityBadge,
  trackArtistLine,
  trackTitle,
  type KeyNotation,
  type TrackRecord,
} from "@muse/domain"

import { trackRowLabel } from "../a11y.ts"
import { CoverArt } from "../components/ui/cover-art.tsx"
import { Icon } from "../components/ui/icon.tsx"
import { IconButton } from "../components/ui/icon-button.tsx"
import { ListRow } from "../components/ui/list-row.tsx"
import { HStack } from "../components/ui/stack.tsx"
import { QualityBadge } from "../components/ui/quality-badge.tsx"
import { Txt } from "../components/ui/txt.tsx"
import { hitBox } from "../hit.ts"
import { GAP, stackStyle } from "../layout.ts"
import { color, measure, stroke } from "../theme.ts"
import { QUALITY_GUTTER, ROW_TRAIL } from "./types.ts"

export function TrackRow({
  track,
  index,
  selected,
  focused,
  ring,
  playing,
  coverSrc,
  coverLoading,
  keyNotation,
  onSelect,
  onPlay,
  onMenu,
}: {
  track: TrackRecord
  index: number
  selected: boolean
  focused: boolean
  /** Keyboard cursor ring; a clicked row shows only its fill. */
  ring: boolean
  playing: boolean
  coverSrc: string | null
  coverLoading?: boolean
  keyNotation: KeyNotation
  onSelect: (event: { modifiers?: { shift?: boolean; cmd?: boolean; ctrl?: boolean }; clickCount?: number }) => void
  onPlay: () => void
  onMenu: (x: number, y: number) => void
}) {
  void index
  const title = trackTitle(track)
  const artist = trackArtistLine(track)
  const quality = formatQualityBadge(track)
  return (
    <ListRow
      selected={selected}
      focused={focused}
      ring={ring}
      label={trackRowLabel(title, artist, formatDuration(track.durationSecs), track.playable)}
      onClick={(event) => {
        onSelect(event)
        if ((event.clickCount ?? 1) >= 2 && track.playable) onPlay()
      }}
      onAuxClick={(event) => {
        if (event.isRightClick) {
          onSelect({ modifiers: undefined, clickCount: 1 })
          onMenu(event.x ?? 0, event.y ?? 0)
        }
      }}
    >
      <div
        style={{
          flexGrow: 1,
          minWidth: 0,
          height: measure.row,
          paddingLeft: GAP.md,
          paddingRight: GAP.lg,
          ...stackStyle({ direction: "row", gap: "md", align: "center" }),
        }}
      >
        <div
          testId={playing ? "Pause" : "Play"}
          onClick={(event) => {
            onSelect({ clickCount: 1 })
            // One click plays; the second click of a double-click is the same gesture.
            if (track.playable && (event.clickCount ?? 1) === 1) onPlay()
          }}
          style={{
            ...hitBox,
            width: measure.thumb,
            height: measure.thumb,
            flexShrink: 0,
            cursor: "default",
          }}
        >
          <CoverArt src={coverSrc} loading={coverLoading} size={measure.thumb} />
        </div>
        <div
          style={{
            flexGrow: 1,
            minWidth: 0,
            height: measure.controlSm,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: stroke.hairline,
          }}
        >
          <HStack gap="xs" style={{ minWidth: 0 }}>
            {/* Shape, not hue: the playing row must read without color. */}
            {playing ? <Icon name="volume" color={color.foreground} size={12} /> : null}
            <Txt tone="foreground" size="body" weight="medium" truncate>
              {title}
            </Txt>
          </HStack>
          {(() => {
            const meta = [artist || null, track.playable ? null : "Unplayable"].filter(Boolean).join(" · ")
            return meta ? (
              <Txt tone="muted" size="micro" truncate>
                {meta}
              </Txt>
            ) : null
          })()}
        </div>
        <Txt tone="muted" size="micro" mono style={{ width: measure.bpmCol, flexShrink: 0 }}>
          {formatBpm(track.bpm) || "—"}
        </Txt>
        <Txt tone="muted" size="micro" mono style={{ width: measure.keyCol, flexShrink: 0 }}>
          {formatKey(track.musicalKey, keyNotation) || "—"}
        </Txt>
        <Txt tone="muted" size="micro" mono style={{ width: measure.durationCol, flexShrink: 0 }}>
          {formatDuration(track.durationSecs)}
        </Txt>
        <div style={{ width: QUALITY_GUTTER, flexShrink: 0 }} />
        <QualityBadge label={quality} />
      </div>
      {selected || focused ? (
        <IconButton
          name="more"
          size="sm"
          label="Track actions"
          onClick={(event) => onMenu(event?.x ?? 0, event?.y ?? 0)}
        />
      ) : (
        <div style={{ width: measure.iconSm, height: measure.iconSm, flexShrink: 0 }} />
      )}
      <div style={{ width: ROW_TRAIL, flexShrink: 0 }} />
    </ListRow>
  )
}
