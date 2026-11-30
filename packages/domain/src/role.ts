import type { WriterStatus } from "@muse/contract"

/** Decided by the Writer lock. A vault is opened again when it changes. */
export type Role = WriterStatus["role"]
