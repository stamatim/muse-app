import { useEffect, useState } from "react"

import { covers } from "../cover-cache.ts"

export function useCovers() {
  const [coverTick, setCoverTick] = useState(0)
  useEffect(() => covers.subscribe(() => setCoverTick((value) => value + 1)), [])

  const coverFor = (path: string | null | undefined) => {
    void coverTick
    const peek = path ? covers.peek(path) : undefined
    return typeof peek === "string" ? peek : null
  }

  const coverPending = (path: string | null | undefined) => {
    void coverTick
    return Boolean(path) && covers.peek(path ?? "") === undefined
  }

  return { coverTick, coverFor, coverPending }
}
