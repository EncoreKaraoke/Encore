// A media row as the wire's `Song` (D-01): what the room, the TV, the library and the lists all show of a song. Split
// from realtime/room-snapshot.ts so song and library code don't import room code for it (#5852); in the contract so a
// phone can read `/api/library`'s rows as songs too (ENC-NGSR-001's Keywords).
// Relative imports only: server.ts reaches this.

import { hasGuidingTrack, readyToSing, signColourOf, type Media } from './index';
import type { Song } from './state';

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
