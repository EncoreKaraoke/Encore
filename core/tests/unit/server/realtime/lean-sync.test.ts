// queue:sync carries the QUEUED songs' media, not the library.
import { test, expect } from 'bun:test';
import { syncEvent, mediaFor } from '$lib/server/realtime/hub';
import { AuthoritativeState } from '$lib/server/state/store';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';

const song = (id: string, loudnessLufs: number | null | undefined): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: `title ${id}`,
	durationSec: 180,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}/instrumental.flac`,
	// `undefined` is a song with no profile at all (a search hit); `null` a profile with nothing measured.
	...(loudnessLufs === undefined ? {} : { songProfile: { ...EMPTY_SONG_PROFILE, loudnessLufs } })
});

function room(catalog: Media[], queued: string[]) {
	const state = new AuthoritativeState();
	queued.forEach((mediaId, i) => {
		const entry: QueueEntry = {
			id: `e${i}`,
			mediaId,
			singerId: 's1',
			status: 'queued',
			rotationSeq: -1,
			addedAt: i + 1
		};
		state.applyQueueOp({ op: 'line.add', entry });
	});
	return { state, mediaById: new Map(catalog.map((m) => [m.id, m])) };
}

test('queue:sync size does not scale with the library: 3 queued + 3,000 rows is under 50 KB and carries exactly the 3', () => {
	const catalog = Array.from({ length: 3000 }, (_, i) => song(`m${i}`, i % 3 === 0 ? -14 + (i % 7) : null));
	const { state, mediaById } = room(catalog, ['m10', 'm2000', 'm2999']);
	const sync = syncEvent(state, { mediaById });
	expect(sync.media?.map((m) => m.id).sort()).toEqual(['m10', 'm2000', 'm2999']);
	expect(JSON.stringify(sync).length).toBeLessThan(50_000);
});

test('mediaFor returns each queued song once, and skips an id the box does not hold', () => {
	const { state, mediaById } = room([song('a', -14), song('b', -12)], ['a', 'a', 'gone', 'b']);
	expect(mediaFor(state.entries, { mediaById }).map((m) => m.id)).toEqual(['a', 'b']);
});
