import type { ConflictChoice, SyncConflict } from "@muse/contract"

import { Badge, Button } from "./ui.tsx"
import { conflictSentence, FIELD_NAMES, fileName } from "./words.ts"

const shown = (value: string | null) => value ?? "—"

/** The tags the two versions of a Sync conflict disagree on, side by side. */
export const ConflictDifferences = ({ conflict }: { conflict: SyncConflict }) =>
  conflict.differing.length === 0 ? (
    <p className="text-body-sm text-fg-secondary">Their tags are the same.</p>
  ) : (
    <table className="my-1 w-full table-fixed text-left text-body-sm">
      <thead className="text-caption text-fg-tertiary">
        <tr>
          <th scope="col" className="w-24 py-1 pr-3 font-normal">
            Tag
          </th>
          <th scope="col" className="py-1 pr-3 font-normal">
            Original
          </th>
          <th scope="col" className="py-1 font-normal">
            Conflict copy
          </th>
        </tr>
      </thead>
      <tbody>
        {conflict.differing.map(({ field, original, copy }) => (
          <tr key={field} className="border-t border-border-subtle align-baseline">
            <th scope="row" className="py-1 pr-3 font-normal text-fg-secondary">
              {FIELD_NAMES[field]}
            </th>
            <td className="py-1 pr-3 break-words">{shown(original)}</td>
            <td className="py-1 break-words">{shown(copy)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )

/** The two answers to a Sync conflict card. */
export const ConflictButtons = ({
  conflict,
  disabled,
  onKeep,
  size,
  inRow = false,
}: {
  conflict: SyncConflict
  disabled: boolean
  onKeep: (keep: ConflictChoice) => void
  size?: "sm" | "md"
  /** On a card that is a row of the list, which the keyboard reaches through the inspector instead. */
  inRow?: boolean
}) => {
  const tabIndex = inRow ? -1 : undefined
  const name = fileName(conflict.original)
  return (
    <>
      <Button
        size={size}
        variant="primary"
        disabled={disabled}
        onClick={() => onKeep("original")}
        tabIndex={tabIndex}
        aria-label={`Keep the original ${name}`}
      >
        Keep the original
      </Button>
      <Button
        size={size}
        disabled={disabled}
        onClick={() => onKeep("copy")}
        tabIndex={tabIndex}
        aria-label={`Keep the conflict copy of ${name}`}
      >
        Keep the conflict copy
      </Button>
    </>
  )
}

/** A Sync conflict card (#69), for a file of the Inbox or the Library. */
export const ConflictCard = ({
  conflict,
  title,
  canSettle,
  onKeep,
  inRow = false,
}: {
  conflict: SyncConflict
  /** What the original is called, as the rest of the Inbox names it. */
  title: string
  canSettle: boolean
  onKeep: (keep: ConflictChoice) => void
  inRow?: boolean
}) => (
  <>
    <Badge tone="warning">Sync conflict</Badge>
    <div className="w-full min-w-0">
      <div className="truncate text-heading-sm">{title}</div>
      <div className="text-body-sm text-fg-secondary">{conflictSentence(conflict)}</div>
      <ConflictDifferences conflict={conflict} />
      <div className="truncate font-mono text-caption leading-[18px] text-fg-tertiary">{conflict.original}</div>
    </div>
    <div className="flex flex-wrap gap-2">
      <ConflictButtons conflict={conflict} disabled={!canSettle} onKeep={onKeep} size="sm" inRow={inRow} />
    </div>
  </>
)
