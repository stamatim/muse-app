import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useRef, useState } from "react"
import type { InboxTrack } from "@muse/contract"

import { coverAtom } from "./client.ts"

const CoverImage = ({ track, size }: { track: InboxTrack; size: "small" | "full" }) => {
  const cover = useAtomValue(coverAtom({ path: track.path, revision: track.revision, size }))
  const url = AsyncResult.isSuccess(cover) ? cover.value : null
  return url ? <img src={url} alt="" draggable={false} className="size-full object-cover" /> : null
}

/** Loads the cover only once it is near the screen. */
export const Cover = ({
  track,
  size,
  className,
  inLibrary = false,
}: {
  track: InboxTrack
  size: "small" | "full"
  className: string
  /** A Library track, which has no lane: it is never enriched. */
  inLibrary?: boolean
}) => {
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (near || !box.current) return
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), {
      rootMargin: "200px",
    })
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [near])
  const hasCover = (inLibrary || track.lane !== null) && track.coverSide !== null
  return (
    <div ref={box} aria-hidden className={`shrink-0 overflow-hidden bg-sunken ${className}`}>
      {near && hasCover && <CoverImage track={track} size={size} />}
    </div>
  )
}
