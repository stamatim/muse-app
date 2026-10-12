import { Data } from "effect"

export class WindowsUnsupported extends Data.TaggedError("WindowsUnsupported")<{}> {}

export class VaultNotChosen extends Data.TaggedError("VaultNotChosen")<{}> {}

export class IdentityFailed extends Data.TaggedError("IdentityFailed")<{
  readonly path: string
  readonly cause: string
}> {}

export class SameFormatDuplicate extends Data.TaggedError("SameFormatDuplicate")<{
  readonly droppedPath: string
  readonly keptPath: string
}> {}

export class DjLibraryPathMissing extends Data.TaggedError("DjLibraryPathMissing")<{}> {}

export class NotProcessed extends Data.TaggedError("NotProcessed")<{
  readonly path: string
}> {}

export class YtDlpMissing extends Data.TaggedError("YtDlpMissing")<{}> {}

export class IngestFailed extends Data.TaggedError("IngestFailed")<{
  readonly url: string
  readonly cause: string
}> {}

export class FileMoveFailed extends Data.TaggedError("FileMoveFailed")<{
  readonly from: string
  readonly to: string
  readonly cause: string
}> {}

export class TrashFailed extends Data.TaggedError("TrashFailed")<{
  readonly path: string
  readonly cause: string
}> {}

export class TrackNotFound extends Data.TaggedError("TrackNotFound")<{
  readonly path: string
}> {}

export class FileIoFailed extends Data.TaggedError("FileIoFailed")<{
  readonly op: string
  readonly path: string
  readonly cause: string
}> {}

export { JobCancelled } from "./job-control.ts"
