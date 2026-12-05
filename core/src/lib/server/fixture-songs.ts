// G-28 (01 §7.1): a page loaded with `?at=` reads the fixture room's songs, which the library behind it doesn't have,
// so `/duet/[mediaId]` asks these whether a song is known. Only a fixture build ever marks a request
// (dev/fixture-route.ts).

type SongLocals = { fixtureSongs?: ReadonlySet<string> };

export function markFixtureSongs(locals: object, ids: Iterable<string>): void {
	(locals as SongLocals).fixtureSongs = new Set(ids);
}

/** The fixture room's song ids, or undefined when the page is on the real room. */
export const fixtureSongs = (locals: object | undefined): ReadonlySet<string> | undefined =>
	(locals as SongLocals | undefined)?.fixtureSongs;
