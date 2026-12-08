// ENC-API-147 (03 D-47): GET /api/tv/turns/{turnId}/lyrics, the TV's `now.lyricsUrl`. Only for the turn on stage
// (403), 404 when the song has no lyrics (the TV's no-lyrics state), else the turn's LyricDoc.
import { afterEach, expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';
import { GET } from '$routes/api/tv/turns/[turnId]/lyrics/+server';

const APP_KEY = Symbol.for('encore.app');
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

const file = { lines: [{ start: 1, end: 2, text: 'hello', words: [{ word: 'hello', start: 1, end: 2 }] }] };
const media = (id: string, lyrics: boolean): Media =>
	({
		id,
		source: 'youtube',
		sourceRef: id,
		title: id,
		durationSec: 200,
		stemStatus: 'ready',
		songProfile: EMPTY_SONG_PROFILE,
		...(lyrics && { lyricsRef: `derived/lyrics/${id}.json` })
	}) as Media;
const entry = (id: string, mediaId: string, status: QueueEntry['status'], rotationSeq: number, partnerId?: string) =>
	({
		id,
		mediaId,
		singerId: 'jo',
		status,
		addedAt: 0,
		rotationSeq,
		...(partnerId && { partnerId, duet: { state: 'joined' } })
	}) as QueueEntry;

function install(next: QueueEntry = entry('e-next', 'm2', 'queued', 1)) {
	const app = {
		state: {
			entries: [entry('e-now', 'm1', 'playing', 0, 'priya'), next, entry('e-later', 'm1', 'queued', 2)],
			playback: { currentEntryId: 'e-now' }
		},
		mediaById: new Map([
			['m1', media('m1', true)],
			['m2', media('m2', false)],
			['m3', media('m3', true)]
		]),
		mediaStore: { get: async () => new Response(JSON.stringify(file)).body },
		surpriseHolds: { live: () => new Map() },
		now: () => 0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
}

const call = (turnId: string) =>
	GET({
		params: { turnId },
		request: new Request(`http://127.0.0.1/api/tv/turns/${turnId}/lyrics`)
	} as never) as Promise<Response>;

test('the turn on stage gets its LyricDoc, each line stamped with this turn’s duet part', async () => {
	install();
	const res = await call('e-now');
	expect(res.status).toBe(200);
	const doc = await res.json();
	expect(doc).toMatchObject({ songId: 'm1', lines: [{ startMs: 1000, endMs: 2000, text: 'hello', part: 'a' }] });
	expect(typeof doc.version).toBe('number');
});

test('a turn not on stage is refused with 403, the next one included (#3840: the TV reads only the stage turn)', async () => {
	install();
	const later = await call('e-later');
	expect(later.status).toBe(403);
	expect(await later.json()).toMatchObject({ ok: false, code: 'forbidden' });
	// The next turn, with lyrics, and a surprise one: neither is served, so no next turn's words leave the box.
	for (const next of [entry('e-next', 'm3', 'queued', 1), { ...entry('e-next', 'm3', 'queued', 1), surprise: true }]) {
		install(next as QueueEntry);
		const res = await call('e-next');
		expect(res.status).toBe(403);
		expect(JSON.stringify(await res.json())).not.toContain('hello');
	}
});

test('the turn on stage with no lyrics is 404, the no-lyrics state', async () => {
	install();
	const app = (globalThis as Record<PropertyKey, unknown>)[APP_KEY] as {
		state: { playback: { currentEntryId: string } };
	};
	app.state.playback.currentEntryId = 'e-next';
	const res = await call('e-next');
	expect(res.status).toBe(404);
	expect(await res.json()).toMatchObject({ ok: false, code: 'not_found' });
});
