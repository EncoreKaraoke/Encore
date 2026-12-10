// C-14 Add songs to a crate (§5, §6, §7, §11): the lists the sheet shows and the one add-many it sends.
import { afterEach, expect, test } from 'bun:test';
import type { Shelf, Song } from '$lib/contract';
import { MAX_ADD_MANY } from '$lib/contract/crates';
import { historyOf, matchesOf, MAX_ROWS, noteOf, serverApi, toggled } from '$lib/client/room/crates/add-songs';

const song = (id: string, state: Song['state'] = 'ready'): Song => ({
	id,
	title: id,
	artist: 'A',
	durationSec: 1,
	state,
	duet: false,
	hasGuide: false,
	signColour: 'pink'
});
const shelf = (id: Shelf['id'], ids: string[]): Shelf => ({
	id,
	title: '',
	songs: ids.map((x) => song(x)),
	seeAll: true
});

test('the history: The room loves then Sung tonight, deduped, without the crate, at most 12 (AT-05)', () => {
	const shelves = [
		shelf('you-sang-last-time', ['z']),
		shelf('sung-tonight', ['c', 'd', 'a']),
		shelf('room-loves', ['a', 'b', 'x'])
	];
	expect(historyOf(shelves, new Set(['x'])).map((s) => s.id)).toEqual(['a', 'b', 'c', 'd']);
	const twenty = Array.from({ length: 20 }, (_, i) => `s${i}`);
	const many = [shelf('room-loves', twenty)];
	expect(historyOf(many, new Set())).toHaveLength(MAX_ROWS);
	expect(historyOf([], new Set())).toEqual([]);
});

test('the matches: ready ones, then online ones, then the ones it cannot make, without the crate, at most 12', () => {
	const r = { part: 'library' as const, q: 'a', ready: [song('r1'), song('in')], cant: [song('c1', 'cant')], total: 3 };
	expect(matchesOf(r, new Set(['in'])).map((s) => s.id)).toEqual(['r1', 'c1']);
	expect(matchesOf(r, new Set(['in']), [song('o1', 'prep'), song('r1')]).map((s) => s.id)).toEqual(['r1', 'o1', 'c1']);
});

test("a row's note: needs prep, can't make tonight, on hold; none when ready", () => {
	expect([noteOf('ready'), noteOf('prep'), noteOf('cant'), noteOf('held')]).toEqual([
		null,
		'needsPrep',
		'cant',
		'held'
	]);
});

test('ticks are by id, in the order made; a second tap unticks (§6, §11)', () => {
	let t: string[] = [];
	for (const id of ['b', 'a', 'c', 'a']) t = toggled(t, id);
	expect(t).toEqual(['b', 'c']);
});

test('ticks stop at one add-many: a 51st is refused, so the toast counts what is sent', () => {
	let t: string[] = [];
	for (let i = 0; i < MAX_ADD_MANY + 1; i++) t = toggled(t, `s${i}`);
	expect(t).toHaveLength(MAX_ADD_MANY);
	expect(toggled(t, 's0')).toHaveLength(MAX_ADD_MANY - 1);
});

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));
function answer(body: unknown, status = 200) {
	const sent: { url: string; method?: string; body: unknown }[] = [];
	globalThis.fetch = (async (url: string, init?: RequestInit) => {
		sent.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
		return new Response(JSON.stringify(body), { status });
	}) as typeof fetch;
	return sent;
}

test('AT-07: one PUT …/items add-many with the ticked ids, answering its Undo; Undo spends that token', async () => {
	const sent = answer({ ok: true, data: { items: [], undo: 'u1' } });
	expect(await serverApi.add('belters', ['a', 'b'])).toEqual({ ok: true, undo: 'u1' });
	expect(await serverApi.undo('belters', 'u1')).toBe(null);
	expect(sent).toEqual([
		{ url: '/api/room/crates/belters/items', method: 'PUT', body: { op: 'add-many', songIds: ['a', 'b'] } },
		{ url: '/api/room/crates/belters/items', method: 'PUT', body: { op: 'undo', undo: 'u1' } }
	]);
});

test('#4939: a late Undo says why (410 undo_expired), any other refusal is a plain failure', async () => {
	answer({ ok: false, code: 'undo_expired', retryable: false }, 410);
	expect(await serverApi.undo('belters', 'u1')).toBe('undo_expired');
	answer({ ok: false, code: 'locked', retryable: false }, 403);
	expect(await serverApi.undo('belters', 'u1')).toBe('failed');
});

test('the online part asks part=online and answers its songs', async () => {
	const sent = answer({ ok: true, data: { part: 'online', q: 'dan', online: [song('o1', 'prep')], clipped: false } });
	expect((await serverApi.online('dan', new AbortController().signal))?.map((s) => s.id)).toEqual(['o1']);
	expect(sent[0]?.url).toBe('/api/songs/search?q=dan&part=online');
	answer({ ok: false, code: 'internal' }, 500);
	expect(await serverApi.online('dan', new AbortController().signal)).toBeNull();
});

test('a refusal is locked or not_found when the server says so, else a failure to try again', async () => {
	answer({ ok: false, code: 'locked' }, 403);
	expect(await serverApi.add('belters', ['a'])).toEqual({ ok: false, code: 'locked' });
	answer({ ok: false, code: 'not_found' }, 404);
	expect(await serverApi.add('belters', ['a'])).toEqual({ ok: false, code: 'not_found' });
	answer({ ok: false, code: 'internal' }, 500);
	expect(await serverApi.add('belters', ['a'])).toEqual({ ok: false, code: 'failed' });
	globalThis.fetch = (async () => {
		throw new Error('offline');
	}) as unknown as typeof fetch;
	expect(await serverApi.add('belters', ['a'])).toEqual({ ok: false, code: 'failed' });
});
