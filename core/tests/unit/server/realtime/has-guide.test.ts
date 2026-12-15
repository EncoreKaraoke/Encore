// #5781: the phone's Guide control and the server's `play.guide` gate read one rule, `hasGuidingTrack`. A song
// separated before the guide mix existed has a vocals stem but no guide, so the sheet shows Guide off.
import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, hasGuidingTrack, type Media } from '$lib/contract';
import { songOf } from '$lib/server/realtime/room-snapshot';

const media = (over: Partial<Media>): Media => ({
	id: 'm1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 120,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE,
	...over
});

test('a vocals stem with no guide mix offers no guide, as play.guide refuses it', () => {
	const old = media({ vocalsRef: 'derived/stems/m1-vocals.flac' });
	expect(songOf(old).hasGuide).toBe(false);
	expect(songOf(old).hasGuide).toBe(hasGuidingTrack(old));

	const mixed = media({ vocalsRef: 'derived/stems/m1-vocals.flac', guideMixRef: 'derived/stems/m1-guide.flac' });
	expect(songOf(mixed).hasGuide).toBe(true);
	expect(songOf(mixed).hasGuide).toBe(hasGuidingTrack(mixed));
});
