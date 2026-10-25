import { useState } from "react"
import type { AppSettings } from "@muse/domain"

import { Button } from "../components/ui/button.tsx"
import { TextField } from "../components/ui/field.tsx"
import { Page } from "../components/ui/page.tsx"
import { SectionCard } from "../components/ui/section-card.tsx"
import { Txt } from "../components/ui/txt.tsx"
import { folderPickHint } from "../empty-copy.ts"
import { pickFolder } from "../folder-picker.ts"
import { canOpenVault, normalizePickedFolder } from "./settings-paths.ts"

export function SetupPane({
  settings,
  setSettings,
  onOpen,
  busy,
  error,
  onTyping,
}: {
  settings: AppSettings
  setSettings: (settings: AppSettings) => void
  onOpen: (path: string) => Promise<void>
  busy: boolean
  error: string | null
  onTyping: (focused: boolean) => void
}) {
  const [pickHint, setPickHint] = useState<string | null>(null)
  return (
    <Page maxWidth={560}>
      <Txt size="display" weight="bold">
        Choose a vault
      </Txt>
      {error ? (
        <Txt tone="text" size="body">
          {error}
        </Txt>
      ) : null}
      <SectionCard
        title="Vault"
        description="Inbox, collection, and cold storage live here. The DJ library folder can sit anywhere. Browse, then Open vault."
        actions={
          <>
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                const path = normalizePickedFolder(await pickFolder("Choose Muse vault"))
                if (path) {
                  setPickHint(null)
                  setSettings({ ...settings, vaultPath: path })
                } else setPickHint(folderPickHint())
              }}
            >
              Browse
            </Button>
            <Button
              disabled={!canOpenVault(settings.vaultPath, busy)}
              onClick={() => settings.vaultPath && onOpen(settings.vaultPath.trim())}
            >
              Open vault
            </Button>
          </>
        }
      >
        <TextField
          label="Vault folder"
          value={settings.vaultPath ?? ""}
          placeholder="/Users/you/Music/Muse"
          onChange={(vaultPath) => setSettings({ ...settings, vaultPath })}
          onSubmit={() => {
            if (canOpenVault(settings.vaultPath, busy) && settings.vaultPath) void onOpen(settings.vaultPath.trim())
          }}
          onFocusChange={onTyping}
        />
        {pickHint ? (
          <Txt tone="muted" size="caption">
            {pickHint}
          </Txt>
        ) : null}
      </SectionCard>
    </Page>
  )
}
