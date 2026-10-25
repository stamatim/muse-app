import type { TrackRecord } from "@muse/domain"

import { buildPaletteCommands } from "../command-palette.ts"
import { CommandPalette } from "../components/ui/command-palette.tsx"
import { ActionMenu } from "../components/ui/menu.tsx"
import { Toaster } from "../components/ui/toaster.tsx"
import { GAP } from "../layout.ts"
import { TITLEBAR_CLEARANCE } from "../theme.ts"
import { actionsForTracks, type TrackActionId } from "../track-actions.ts"
import type { Toast } from "../toast-queue.ts"

export function LibraryOverlays({
  toasts,
  onToasts,
  onUndo,
  paletteOpen,
  paletteContext,
  onTyping,
  onClosePalette,
  onRunPalette,
  menu,
  menuTracks,
  selected,
  selectionPaths,
  onPickAction,
  onCloseMenu,
}: {
  toasts: Toast[]
  onToasts: (toasts: Toast[] | ((current: Toast[]) => Toast[])) => void
  onUndo: (toast: Toast) => void
  paletteOpen: boolean
  paletteContext: Parameters<typeof buildPaletteCommands>[0]
  onTyping: (focused: boolean) => void
  onClosePalette: () => void
  onRunPalette: (id: string) => void
  menu: { path: string; x: number; y: number } | null
  menuTracks: TrackRecord[]
  selected: TrackRecord | null
  selectionPaths: string[]
  onPickAction: (id: TrackActionId, paths: string[]) => void
  onCloseMenu: () => void
}) {
  return (
    <>
      <Toaster toasts={toasts} onChange={onToasts} onAction={(toast) => void onUndo(toast)} />
      {paletteOpen ? (
        <CommandPalette
          commands={buildPaletteCommands(paletteContext)}
          onTyping={onTyping}
          onClose={onClosePalette}
          onRun={(id) => void onRunPalette(id)}
        />
      ) : null}
      {menu ? (
        <anchored
          position={menu.x > 8 ? { x: menu.x, y: menu.y } : { x: 0, y: TITLEBAR_CLEARANCE + 120 }}
          anchor="topLeft"
          fit="switch"
          snapMargin={GAP.sm}
        >
          <ActionMenu
            items={actionsForTracks(menuTracks.length ? menuTracks : selected ? [selected] : [])}
            onPick={(id) =>
              void onPickAction(
                id as TrackActionId,
                selectionPaths.length ? selectionPaths : [menu.path],
              )
            }
            onClose={onCloseMenu}
          />
        </anchored>
      ) : null}
    </>
  )
}
