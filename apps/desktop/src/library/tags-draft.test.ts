import { describe, expect, test } from "bun:test"

import { emptyTags, tagsFromTrack } from "./tags-draft.ts"

describe("inspector tag draft", () => {
  test("empty tags are blank strings for every field", () => {
    expect(emptyTags).toEqual({
      title: "",
      artist: "",
      albumArtist: "",
      album: "",
      date: "",
      trackNumber: "",
      genres: "",
      remixer: "",
      label: "",
    })
  })

  test("null metadata becomes empty strings so the inspector fields stay controlled", () => {
    expect(
      tagsFromTrack({
        title: "Alpha",
        artist: null,
        albumArtist: undefined,
        album: "LP",
        date: "2024",
        trackNumber: "2",
        genres: null,
        remixer: "",
        label: undefined,
      }),
    ).toEqual({
      title: "Alpha",
      artist: "",
      albumArtist: "",
      album: "LP",
      date: "2024",
      trackNumber: "2",
      genres: "",
      remixer: "",
      label: "",
    })
  })
})
