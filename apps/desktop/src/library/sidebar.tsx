import type { TrackRecord } from "@muse/domain"

import { SidebarRow } from "../components/ui/sidebar-row.tsx"
import { VStack } from "../components/ui/stack.tsx"
import { Txt } from "../components/ui/txt.tsx"
import { GAP } from "../layout.ts"
import { scrollYGrow } from "../scroll.ts"
import { color, TITLEBAR_CLEARANCE } from "../theme.ts"
import { VIEWS, type View } from "./types.ts"

export type RoomCounts = {
  inbox: number
  collection: number
  dj: number
  cold: number
}

export const roomChangeStaysOnTrack = (
  next: View,
  selected: TrackRecord | null,
  selectedPath: string | null,
): string | null => {
  const stays = next !== "settings" && selected?.room === next
  return stays ? selectedPath : null
}

export function LibrarySidebar({
  width,
  view,
  counts,
  selected,
  selectedPath,
  onGo,
}: {
  width: number
  view: View
  counts: RoomCounts
  selected: TrackRecord | null
  selectedPath: string | null
  onGo: (next: View, stayPath: string | null) => void
}) {
  return (
    <VStack
      gap="sm"
      style={{
        width,
        flexShrink: 0,
        height: "100%",
        minHeight: 0,
        backgroundColor: color.sidebar,
        paddingTop: TITLEBAR_CLEARANCE,
        paddingLeft: GAP.md,
        paddingRight: GAP.md,
      }}
    >
      <VStack gap="xs" style={{ paddingLeft: GAP.sm, paddingRight: GAP.sm, paddingBottom: GAP.sm }}>
        <Txt size="title" weight="bold">
          Muse
        </Txt>
        <Txt tone="muted" size="micro">
          Workshop before the booth · ⌘K
        </Txt>
      </VStack>
      <VStack gap="xs" role="navigation" aria-label="Library" style={scrollYGrow}>
        {VIEWS.map((entry) => (
          <SidebarRow
            key={entry.id}
            icon={entry.icon}
            label={entry.label}
            count={entry.id === "settings" ? undefined : counts[entry.id]}
            active={view === entry.id}
            onClick={() => onGo(entry.id, roomChangeStaysOnTrack(entry.id, selected, selectedPath))}
          />
        ))}
      </VStack>
    </VStack>
  )
}
