import { Autocomplete } from "@base-ui/react/autocomplete"
import { Dialog } from "@base-ui/react/dialog"
import { useRef, useState } from "react"

import { Kbd } from "./ui.tsx"

export type Command = {
  readonly id: string
  readonly label: string
  readonly keys?: string
  readonly disabled?: boolean
  readonly run: () => void
}

export type CommandGroup = {
  readonly value: string
  readonly items: readonly Command[]
  /** One command for each of many things: only listed once something is searched for. */
  readonly isLong?: boolean
}

/** More than anyone reads. */
const MAX_OF_LONG = 20

/** Every word, in any order. */
const matches = (label: string, query: string): boolean => {
  const text = label.toLocaleLowerCase()
  return query
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

const search = (groups: readonly CommandGroup[], query: string): CommandGroup[] =>
  groups
    .map((group) => {
      if (group.isLong && !query) return { ...group, items: [] }
      const found = group.items.filter(({ label }) => matches(`${label} ${group.value}`, query))
      return { ...group, items: group.isLong ? found.slice(0, MAX_OF_LONG) : found }
    })
    .filter(({ items }) => items.length > 0)

export const Palette = ({
  open,
  onOpenChange,
  groups,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Asked for only while the palette is open. */
  groups: () => readonly CommandGroup[]
}) => {
  const chosen = useRef<Command | null>(null)
  return (
    <Dialog.Root
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(isOpen) => {
        if (isOpen) return
        // Once the focus is free, as a command may move it.
        const command = chosen.current
        chosen.current = null
        command?.run()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-(--z-overlay) bg-(--overlay)" />
        <Dialog.Viewport className="fixed inset-0 z-(--z-modal) flex items-start justify-center px-4 pt-[12vh] pb-4">
          <Dialog.Popup
            aria-label="Command palette"
            finalFocus={() => chosen.current === null}
            className="flex max-h-[min(480px,76vh)] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl bg-modal shadow-lg"
          >
            <Commands
              groups={groups}
              onChoose={(command) => {
                chosen.current = command
                onOpenChange(false)
              }}
            />
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

const Commands = ({
  groups,
  onChoose,
}: {
  groups: () => readonly CommandGroup[]
  onChoose: (command: Command) => void
}) => {
  const [query, setQuery] = useState("")
  return (
    <Autocomplete.Root
      open
      inline
      mode="none"
      items={search(groups(), query.trim())}
      itemToStringValue={({ label }: Command) => label}
      value={query}
      onValueChange={(next, { reason }) => {
        // Choosing one closes the palette; it doesn't search for it.
        if (reason !== "item-press") setQuery(next)
      }}
      autoHighlight="always"
      keepHighlight
    >
      <div className="p-1.5">
        <Autocomplete.Input
          aria-label="Search commands"
          placeholder="Search actions and rooms"
          className="h-(--control-lg) w-full rounded-lg bg-transparent px-3 text-body placeholder:text-fg-tertiary focus-visible:-outline-offset-2"
        />
      </div>
      <div className="min-h-0 overflow-y-auto border-t border-border-default">
        <Autocomplete.Empty>
          <p className="px-4 py-6 text-center text-fg-secondary">Nothing called that.</p>
        </Autocomplete.Empty>
        <Autocomplete.List className="px-1.5 pb-1.5">
          {(group: CommandGroup) => (
            <Autocomplete.Group key={group.value} items={group.items}>
              <Autocomplete.GroupLabel className="px-3 pt-3 pb-1 font-mono text-[11px] leading-4 font-medium tracking-[0.04em] text-fg-tertiary uppercase">
                {group.value}
              </Autocomplete.GroupLabel>
              <Autocomplete.Collection>
                {(command: Command) => (
                  <Autocomplete.Item
                    key={command.id}
                    value={command}
                    disabled={command.disabled ?? false}
                    onClick={() => onChoose(command)}
                    className="flex min-h-9 scroll-my-8 items-center justify-between gap-4 rounded-lg px-3 py-1.5 data-disabled:text-fg-disabled data-highlighted:bg-component-hover"
                  >
                    <span className="min-w-0 truncate">{command.label}</span>
                    {command.keys && <Kbd>{command.keys}</Kbd>}
                  </Autocomplete.Item>
                )}
              </Autocomplete.Collection>
            </Autocomplete.Group>
          )}
        </Autocomplete.List>
      </div>
    </Autocomplete.Root>
  )
}
