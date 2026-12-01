import { Toast } from "@base-ui/react/toast"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { useEffect, useRef, useState } from "react"
import {
  type InboxTrack,
  MAX_COVER_BYTES,
  type Source,
  type SwapChoice,
  TAG_FIELDS,
  type TagEdits,
  type TagField,
} from "@muse/contract"

import { approveAllAtom, approveAtom, editTagsAtom, resolveCardAtom, setCoverAtom } from "./client.ts"
import { useIsWriter } from "./writer.tsx"
import { approvedAllText, errorText, fileName, refusedText, swappedText } from "./words.ts"

/** Every command that changes an Inbox track, and what is said afterwards. */
const useActions = (undo: (entry: string) => Promise<void>) => {
  const toasts = Toast.useToastManager()
  const approve = useAtomSet(approveAtom, { mode: "promiseExit" })
  const approveAll = useAtomSet(approveAllAtom, { mode: "promiseExit" })
  const editTags = useAtomSet(editTagsAtom, { mode: "promiseExit" })
  const resolveCard = useAtomSet(resolveCardAtom, { mode: "promiseExit" })
  const setCover = useAtomSet(setCoverAtom, { mode: "promiseExit" })
  const [busy, setBusy] = useState(false)

  const say = (description: string) => toasts.add({ description, priority: "high" })
  const complain = (cause: Cause.Cause<unknown>) => say(errorText(Cause.squash(cause)))

  /** `entry` is the Journal entry or batch that the toast's button undoes. */
  const offerUndo = (entry: string, description: string, timeout?: number) =>
    toasts.add({
      id: entry,
      description,
      ...(timeout === undefined ? {} : { timeout }),
      actionProps: {
        children: "Undo",
        onClick: () => {
          toasts.close(entry)
          void undo(entry)
        },
      },
    })

  /** One change at a time. Null when it failed, which has been said. */
  const run = async <A, E>(change: () => Promise<Exit.Exit<A, E>>): Promise<A | null> => {
    setBusy(true)
    const exit = await change()
    setBusy(false)
    if (Exit.isSuccess(exit)) return exit.value
    complain(exit.cause)
    return null
  }

  return {
    busy,
    say,
    approve: async (track: InboxTrack): Promise<boolean> => {
      const moved = await run(() => approve({ payload: { path: track.path } }))
      if (!moved) return false
      offerUndo(
        moved.entry,
        `${fileName(moved.path)} moved to the Library${track.keeper ? ", the old Keeper to Cold storage" : ""}`,
      )
      return true
    },
    approveAll: async (tracks: readonly InboxTrack[]) => {
      const result = await run(() => approveAll({ payload: { paths: tracks.map(({ path }) => path) } }))
      if (!result) return
      if (result.approved.length > 0) offerUndo(result.batch, approvedAllText(result.approved))
      if (result.refused.length > 0) say(refusedText(result.refused))
    },
    /** Whether the edits are kept. */
    edit: async (path: string, edits: TagEdits): Promise<boolean> => {
      setBusy(true)
      const exit = await editTags({ payload: { path, edits } })
      setBusy(false)
      if (Exit.isFailure(exit)) complain(exit.cause)
      return Exit.isSuccess(exit)
    },
    resolve: async (track: InboxTrack, choice: SwapChoice) => {
      const { keeper, path } = track
      if (!keeper) return
      const moved = await run(() => resolveCard({ payload: { path, choice, keeper } }))
      if (!moved) return
      // Relinking is still to be done, so that one stays longer.
      if (choice === "swap") offerUndo(moved.entry, swappedText(track, moved.path), 30_000)
      else offerUndo(moved.entry, `${fileName(path)} moved to Cold storage`)
    },
    setCover: async (path: string, file: File) => {
      // Checked here as well, so a huge file is never sent.
      if (file.size > MAX_COVER_BYTES) return void say(errorText({ _tag: "CoverRejected", reason: "too large" }))
      const exit = await setCover({ payload: { path, image: new Uint8Array(await file.arrayBuffer()) } })
      if (Exit.isFailure(exit)) complain(exit.cause)
    },
  }
}

export type Filter = "all" | "ready" | "attention"

/** What has been typed so far for one track, and not saved yet. */
type Draft = { readonly path: string; readonly tags: Partial<Record<TagField, string>> }

/** The Inbox's lanes, selection and unsaved edits. Kept while another room is open. */
export const useTriage = ({
  source,
  all,
  libraryLeft,
  undo,
}: {
  source: Source | null
  all: readonly InboxTrack[]
  libraryLeft: number | null
  undo: (entry: string) => Promise<void>
}) => {
  const actions = useActions(undo)
  const isWriter = useIsWriter()
  const list = useRef<HTMLDivElement>(null)
  const coverInput = useRef<HTMLInputElement>(null)
  const [filter, setFilter] = useState<Filter>("all")
  const [picked, setPicked] = useState<string | null>(null)
  const [place, setPlace] = useState(0)
  const [draft, setDraft] = useState<Draft | null>(null)

  const tracks = source ? all.filter((track) => track.source === source) : all
  const needsYou = tracks.filter((track) => track.lane === "attention")
  const ready = tracks.filter((track) => track.lane === "ready")
  const reading = tracks.filter((track) => track.lane === null)
  const shown = {
    needsYou: filter === "ready" ? [] : needsYou,
    ready: filter === "attention" ? [] : ready,
    reading: filter === "all" ? reading : [],
  }
  const order = [...shown.needsYou, ...shown.ready, ...shown.reading]

  // When the selected track goes, the one that takes its place is next.
  const index = order.findIndex((track) => track.path === picked)
  if (index >= 0 && index !== place) setPlace(index)
  const selected = order[index >= 0 ? index : Math.min(place, order.length - 1)] ?? null
  const isEditing = draft !== null && draft.path === selected?.path

  const focusRow = (path: string) => {
    const row = list.current?.querySelector<HTMLElement>(`[data-track="${CSS.escape(path)}"]`)
    row?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: "nearest" })
  }

  /** Whether there is nothing left unsaved. */
  const save = async (): Promise<boolean> => {
    if (!draft) return true
    const track = all.find(({ path }) => path === draft.path)
    const edits = Object.fromEntries(
      TAG_FIELDS.flatMap((field) => {
        const typed = draft.tags[field]
        return typed === undefined || typed === (track?.tags[field] ?? "") ? [] : [[field, typed || null]]
      }),
    )
    const hasEdits = track !== undefined && Object.keys(edits).length > 0
    if (hasEdits && (actions.busy || !(await actions.edit(draft.path, edits)))) return false
    setDraft((now) => (now === draft ? null : now))
    return true
  }

  /** Leaving a track saves what was typed for it. One that won't save is gone back to. */
  const pick = (path: string | null) => {
    setPicked(path)
    if (!draft || draft.path === path) return
    void save().then((isSaved) => {
      if (!isSaved) setPicked(draft.path)
    })
  }

  const select = (path: string) => {
    pick(path)
    focusRow(path)
  }

  const step = (by: 1 | -1) => {
    const next = selected && order[order.indexOf(selected) + by]
    if (next) select(next.path)
  }

  const canChange = isWriter && !actions.busy
  const canApprove = canChange && libraryLeft === 0
  const can = {
    approve: canApprove && selected?.lane === "ready" && !isEditing,
    approveAll: canApprove && ready.length > 0,
    edit: canChange && selected?.state === "read" && !isEditing,
    setCover: canChange && selected?.state === "read",
    resolve: canApprove && Boolean(selected?.swap) && !isEditing,
  }

  const approve = async () => {
    if (!can.approve || !selected) return
    const next = order[order.indexOf(selected) + 1] ?? order[order.indexOf(selected) - 1]
    if ((await actions.approve(selected)) && next) select(next.path)
  }

  const approveAll = async () => {
    if (can.approveAll && (await save())) await actions.approveAll(ready)
  }

  const startEditing = () => {
    if (!can.edit || !selected) return
    setPicked(selected.path)
    if (!draft) setDraft({ path: selected.path, tags: {} })
  }

  const stopEditing = (path: string) => {
    setPicked(path)
    requestAnimationFrame(() => focusRow(path))
  }

  // A track that has left the Inbox takes its unsaved edits with it.
  const isOrphan = draft !== null && !all.some(({ path }) => path === draft.path)
  useEffect(() => {
    if (isOrphan) setDraft(null)
  }, [isOrphan])

  return {
    source,
    filter,
    setFilter,
    counts: { all: tracks.length, needsYou: needsYou.length, ready: ready.length, reading: reading.length },
    shown,
    isEmpty: order.length === 0,
    libraryLeft,
    selected,
    list,
    coverInput,
    busy: actions.busy,
    isWriter,
    can,
    pick,
    select,
    step,
    approve,
    approveAll,
    resolve: (choice: SwapChoice) => {
      if (selected && can.resolve) void actions.resolve(selected, choice)
    },
    setCover: (path: string, file: File) => void actions.setCover(path, file),
    chooseCover: () => coverInput.current?.click(),
    wrongDrop: () => void actions.say("Drop an image to set a cover."),
    editing: isEditing ? draft.tags : null,
    startEditing,
    type: (field: TagField, text: string) => setDraft((now) => now && { ...now, tags: { ...now.tags, [field]: text } }),
    /** Keeps what was typed, then goes back to the list. */
    save: async () => {
      if (draft && (await save())) stopEditing(draft.path)
    },
    /** Saves whatever is unsaved before going elsewhere. */
    leave: () => void save(),
    cancel: () => {
      if (!draft) return
      setDraft(null)
      stopEditing(draft.path)
    },
  }
}

export type TriageState = ReturnType<typeof useTriage>
