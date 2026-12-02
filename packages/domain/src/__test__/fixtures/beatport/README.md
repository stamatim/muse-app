Recorded from Beatport on 2026-11-30: `docs.html`, `config.js.txt` (the part that matters), and the error bodies in `beatport.test.ts`. Recorded on 2026-12-01: `challenge.html`, what www.beatport.com sends a client it doesn't trust instead of a page.

`track.json`, `by-isrc.json` and `search.json` need a signed-in account, so they were written by hand from Beatport's documented track fields. Replace them with recordings when there is one.

`track-page.html`, `search-page.html` and `isrc-page.html` are public pages, but Beatport sent a challenge when they were recorded, so they were written by hand too: the same tracks as the JSON files, in the `__NEXT_DATA__` script the site's pages carry. Replace them with recordings from a browser.
