// A media row as the wire's `Song` (D-01): what the room, the TV, the library and the lists all show of a song. Split
// from realtime/room-snapshot.ts so song and library code don't import room code for it (#5852).
// Relative imports only: server.ts reaches this.

import { hasGuidingTrack, readyToSing, signColourOf, vocalRangeOf, type Media } from '../../contract';
import type { Song } from '../../contract/state';

/** `failed`: did making it fail, with nothing queued again (`jobs.songFailed`)? Then it can't be made (`cant`, D-11);
 *  asked only of a song that isn't ready. `held` is the room's (D-12). */
export function songOf(m: Media, failed: () => boolean = () => false): Song {
	const song: Song = {
		id: m.id,
		title: m.title,
		artist: m.artist ?? '',
		durationSec: m.durationSec,
		// Rotation's own gate (#5494): stems alone is not ready, the lyrics step must settle too, or Play shows early.
		state: readyToSing(m) ? 'ready' : failed() ? 'cant' : 'prep',
		// shortcut: a duet SONG is one whose lyrics carry diarized parts, which Media does not hold yet; turns carry
		// their duet (D-07) regardless.
		duet: false,
		// The rule `play.guide` is gated on (#5781): a song separated before the guide mix has vocals but no guide.
		hasGuide: hasGuidingTrack(m),
		signColour: signColourOf(m.id)
	};
	return song;
}

/** NEW-02: `s` with the song's measured vocal range, for song detail and the room's songs; unchanged with none. */
export function withRange(m: Media, s: Song): Song {
	const range = vocalRangeOf(m.songProfile);
	return range ? { ...s, range } : s;
}
