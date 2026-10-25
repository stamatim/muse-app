import { useEffect, useMemo, useState } from "react"

import { debounce } from "../debounce.ts"
import { listStartForQueryChange } from "./track-query.ts"

export function useLibrarySearch() {
  const [query, setQuery] = useState("")
  const [searchDraft, setSearchDraft] = useState("")
  const [listStart, setListStart] = useState(0)
  const applySearch = useMemo(
    () =>
      debounce((value: string) => {
        setQuery(value)
        setListStart(listStartForQueryChange)
      }, 150),
    [],
  )
  useEffect(() => () => applySearch.cancel(), [applySearch])

  const clearSearch = () => {
    applySearch.cancel()
    setSearchDraft("")
    setQuery("")
  }

  return { query, searchDraft, setSearchDraft, applySearch, clearSearch, listStart, setListStart }
}
