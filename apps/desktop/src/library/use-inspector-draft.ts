import { useEffect, useState } from "react"
import { formatBpm, formatKey, type KeyNotation, type TrackRecord } from "@muse/domain"

import { inspectorDraftDirty } from "../dirty-guard.ts"
import { emptyTags, tagsFromTrack } from "./tags-draft.ts"

export function useInspectorDraft(selected: TrackRecord | null, keyNotation: KeyNotation) {
  const [tags, setTags] = useState(emptyTags)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [bpm, setBpm] = useState("")
  const [key, setKey] = useState("")
  const [coverPath, setCoverPath] = useState("")
  const [coverHint, setCoverHint] = useState<string | null>(null)

  useEffect(() => {
    if (!selected) {
      setTags(emptyTags)
      setFields({})
      setBpm("")
      setKey("")
      return
    }
    setTags(tagsFromTrack(selected))
    setFields({ ...selected.fields })
    setBpm(formatBpm(selected.bpm))
    setKey(formatKey(selected.musicalKey, keyNotation))
  }, [selected?.path, keyNotation])

  const tagsDirty = inspectorDraftDirty(selected, tags, fields, coverPath)
  return {
    tags,
    setTags,
    fields,
    setFields,
    bpm,
    setBpm,
    key,
    setKey,
    coverPath,
    setCoverPath,
    coverHint,
    setCoverHint,
    tagsDirty,
  }
}
