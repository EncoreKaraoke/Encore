// A media row as the wire's `Song` (D-01). It lives in the contract, so a phone reads `/api/library`'s rows the same
// way (ENC-NGSR-001); the server's callers keep this path.
// Relative imports only: server.ts reaches this.

import { vocalRangeOf, type Media } from '../../contract';
import type { Song } from '../../contract/state';

export { songOf } from '../../contract/song-of';

/** NEW-02: `s` with the song's measured vocal range, for song detail and the room's songs; unchanged with none. */
export function withRange(m: Media, s: Song): Song {
	const range = vocalRangeOf(m.songProfile);
	return range ? { ...s, range } : s;
}
