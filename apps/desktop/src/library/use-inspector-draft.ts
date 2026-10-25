import { useEffect, useState } from "react"
import type { TrackRecord } from "@muse/domain"

import { inspectorDraftDirty } from "../dirty-guard.ts"
import { emptyTags, tagsFromTrack } from "./tags-draft.ts"

export function useInspectorDraft(selected: TrackRecord | null) {
  const [tags, setTags] = useState(emptyTags)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [coverPath, setCoverPath] = useState("")
  const [coverHint, setCoverHint] = useState<string | null>(null)

  useEffect(() => {
    if (!selected) {
      setTags(emptyTags)
      setFields({})
      return
    }
    setTags(tagsFromTrack(selected))
    setFields({ ...selected.fields })
  }, [selected?.path])

  const tagsDirty = inspectorDraftDirty(selected, tags, fields, coverPath)
  return { tags, setTags, fields, setFields, coverPath, setCoverPath, coverHint, setCoverHint, tagsDirty }
}
