// ENC-API-147 (03 D-47): GET /api/tv/turns/{turnId}/lyrics, the TV's `now.lyricsUrl`. Only for the turn on stage or
// the next one (403), 404 when the song has no lyrics (the TV's no-lyrics state), else the turn's LyricDoc.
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

test('a turn neither on stage nor next is refused with 403; the next one with no lyrics is 404', async () => {
	install();
	const later = await call('e-later');
	expect(later.status).toBe(403);
	expect(await later.json()).toMatchObject({ ok: false, code: 'forbidden' });
	const next = await call('e-next');
	expect(next.status).toBe(404);
	expect(await next.json()).toMatchObject({ ok: false, code: 'not_found' });
});

test('the next turn that is a surprise still hidden from the room is 403: its song and words stay hidden', async () => {
	// The same next turn, not a surprise, is served: the refusal is the surprise's alone.
	install(entry('e-next', 'm3', 'queued', 1));
	expect((await call('e-next')).status).toBe(200);

	install({ ...entry('e-next', 'm3', 'queued', 1), surprise: true } as QueueEntry);
	const res = await call('e-next');
	expect(res.status).toBe(403);
	const body = await res.json();
	expect(body).toMatchObject({ ok: false, code: 'forbidden' });
	expect(JSON.stringify(body)).not.toContain('hello');
});
