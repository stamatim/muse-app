import { useState } from "react"
import { resolveKeyNotation, type AppSettings, type KeyNotation, type SchemaField } from "@muse/domain"

import { Button } from "../components/ui/button.tsx"
import { TextField } from "../components/ui/field.tsx"
import { Page } from "../components/ui/page.tsx"
import { SectionCard } from "../components/ui/section-card.tsx"
import { Segmented } from "../components/ui/segmented.tsx"
import { HStack } from "../components/ui/stack.tsx"
import { Toggle } from "../components/ui/toggle.tsx"
import { Txt } from "../components/ui/txt.tsx"
import { folderPickHint } from "../empty-copy.ts"
import { pickFolder } from "../folder-picker.ts"
import { stackStyle } from "../layout.ts"
import type { MuseSession } from "../runtime.ts"
import { canSaveNewField, normalizePickedFolder, pathDraftValue } from "./settings-paths.ts"

export function SettingsPane({
  settings,
  session,
  schema,
  newFieldKey,
  newFieldLabel,
  setNewFieldKey,
  setNewFieldLabel,
  onSavePaths,
  onChangeKeyNotation,
  onAddField,
  onRemoveField,
  busy,
  onTyping,
}: {
  settings: AppSettings
  session: MuseSession
  schema: SchemaField[]
  newFieldKey: string
  newFieldLabel: string
  setNewFieldKey: (value: string) => void
  setNewFieldLabel: (value: string) => void
  onSavePaths: (settings: AppSettings) => void
  onChangeKeyNotation: (notation: KeyNotation) => void
  onAddField: () => void
  onRemoveField: (key: string) => void
  busy: boolean
  onTyping: (focused: boolean) => void
}) {
  const [draft, setDraft] = useState(settings)
  const [pickHint, setPickHint] = useState<string | null>(null)
  const [removeAsk, setRemoveAsk] = useState<string | null>(null)
  const [tab, setTab] = useState<"folders" | "fields">("folders")
  const browse = async (prompt: string, apply: (path: string) => void) => {
    const path = normalizePickedFolder(await pickFolder(prompt))
    if (path) {
      setPickHint(null)
      apply(path)
    } else setPickHint(folderPickHint())
  }
  return (
    <Page>
      <Txt size="heading" weight="semibold">
        Settings
      </Txt>
      <Segmented
        value={tab}
        options={[
          { id: "folders", label: "Folders" },
          { id: "fields", label: "Metadata" },
        ]}
        onChange={setTab}
      />
      {tab === "folders" ? (
        <SectionCard
          title="Folders"
          description="The DJ library can sit anywhere. Custom metadata stays in this vault under .muse/, keyed by identity."
          actions={
            <Button disabled={busy} onClick={() => onSavePaths(draft)}>
              Save paths
            </Button>
          }
        >
          <TextField
            label="Vault"
            value={pathDraftValue(draft.vaultPath, session.settings.vaultPath)}
            onChange={(vaultPath) => setDraft({ ...draft, vaultPath })}
            onFocusChange={onTyping}
          />
          <TextField
            label="Collection path"
            value={pathDraftValue(draft.collectionPath, session.settings.collectionPath)}
            onChange={(collectionPath) => setDraft({ ...draft, collectionPath })}
            onFocusChange={onTyping}
          />
          <HStack justify="end">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                browse("Choose collection folder", (collectionPath) => setDraft({ ...draft, collectionPath }))
              }
            >
              Browse collection
            </Button>
          </HStack>
          <TextField
            label="DJ library path"
            value={pathDraftValue(draft.djLibraryPath, session.settings.djLibraryPath)}
            placeholder="Any folder, inside or outside the vault"
            onChange={(djLibraryPath) => setDraft({ ...draft, djLibraryPath })}
            onFocusChange={onTyping}
          />
          <HStack justify="end">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                browse("Choose DJ library folder", (djLibraryPath) => setDraft({ ...draft, djLibraryPath }))
              }
            >
              Browse DJ folder
            </Button>
          </HStack>
          <TextField
            label="Filename pattern"
            value={pathDraftValue(draft.filenamePattern, session.settings.filenamePattern)}
            onChange={(filenamePattern) => setDraft({ ...draft, filenamePattern })}
            onFocusChange={onTyping}
          />
          {pickHint ? (
            <Txt tone="muted" size="caption">
              {pickHint}
            </Txt>
          ) : null}
        </SectionCard>
      ) : (
        <>
          <SectionCard
            title="Key notation"
            description="The track list and inspector show Camelot (8A) unless you switch to musical (Am)."
          >
            <Toggle
              on={resolveKeyNotation(settings.keyNotation) === "musical"}
              label="Musical notation"
              onChange={(on) => onChangeKeyNotation(on ? "musical" : "camelot")}
            />
          </SectionCard>
          <SectionCard
            title="Metadata system"
            description="Empty by default. Fields live in the vault under .muse/, keyed by acoustic identity — not beside the wavs."
            actions={
              <Button disabled={!canSaveNewField(newFieldKey, busy)} onClick={onAddField}>
                Add field
              </Button>
            }
          >
            {schema.length === 0 ? (
              <Txt tone="muted" size="body">
                No custom fields yet. Add a key and label below, then Add field.
              </Txt>
            ) : (
              schema.map((field) => (
                <div key={field.key} style={{ ...stackStyle({ direction: "row", gap: "sm", align: "center" }) }}>
                  <Txt size="body" style={{ flexGrow: 1 }}>
                    {field.label} ({field.key})
                  </Txt>
                  {removeAsk === field.key ? (
                    <>
                      <Button variant="outline" size="sm" onClick={() => setRemoveAsk(null)}>
                        Keep field
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setRemoveAsk(null)
                          onRemoveField(field.key)
                        }}
                      >
                        Remove field
                      </Button>
                    </>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => setRemoveAsk(field.key)}>
                      Remove…
                    </Button>
                  )}
                </div>
              ))
            )}
            <TextField
              label="Field key"
              value={newFieldKey}
              onChange={setNewFieldKey}
              onSubmit={() => canSaveNewField(newFieldKey, busy) && onAddField()}
              onFocusChange={onTyping}
            />
            <TextField
              label="Field label"
              value={newFieldLabel}
              onChange={setNewFieldLabel}
              onSubmit={() => canSaveNewField(newFieldKey, busy) && onAddField()}
              onFocusChange={onTyping}
            />
          </SectionCard>
        </>
      )}
    </Page>
  )
}
