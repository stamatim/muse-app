import type { Source } from "@muse/contract"

/** A WIP is unreleased, so any match would be a wrong one. Nothing is known of where an Other came from. */
export const isEnriched = (source: Source): boolean => source === "Beatport" || source === "Downtify"
