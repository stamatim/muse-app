import { Data, Effect } from "effect"

export class JobCancelled extends Data.TaggedError("JobCancelled")<{
  readonly job: string
}> {}

export const isJobCancelled = (error: unknown): error is JobCancelled =>
  Boolean(error && typeof error === "object" && "_tag" in error && error._tag === "JobCancelled")

export const checkAbort = (
  signal: AbortSignal | undefined,
  job: string,
): Effect.Effect<void, JobCancelled> =>
  signal?.aborted ? Effect.fail(new JobCancelled({ job })) : Effect.void

export const formatCancelled = (job: string, done?: number, total?: number): string => {
  if (done != null && total != null && total > 0) return `${job} cancelled · ${done}/${total}`
  return `${job} cancelled`
}
