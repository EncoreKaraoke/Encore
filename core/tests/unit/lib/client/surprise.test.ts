import { afterEach, expect, test } from 'bun:test';
import type { Song } from '$lib/contract';
import { afterAnother, fetchPick, pickOffline, shouldAsk } from '$lib/client/surprise/surprise';
import { t } from '$lib/copy';
import { SEP } from '$lib/copy/sep';

// ENC-DISC-111 (G-11 §5, §7, §8): Surprise me's pure parts.

const song = (id: string, state: Song['state'] = 'ready'): Song =>
	({ id, title: id, artist: 'A', durationSec: 200, state, duet: false }) as Song;

test('G-11-AT-06, AT-10: offline, a pick is a ready song that is not busy and not the one showing', () => {
	const list = [song('a'), song('b'), song('c', 'prep'), song('d'), song('e', 'cant')];
	const busy = new Set(['d']);
	const seen = new Set<string>();
	for (let i = 0; i < 50; i++) seen.add(pickOffline(list, busy, 'a', () => i / 50)!.id);
	expect([...seen]).toEqual(['b']);
	// Nothing left: no pick.
	expect(pickOffline([song('a')], new Set(), 'a')).toBeNull();
});

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});
const answer = (status: number, body: unknown) => {
	let asked = '';
	globalThis.fetch = (async (url: string) => {
		asked = url;
		return new Response(JSON.stringify(body), { status });
	}) as unknown as typeof fetch;
	return () => asked;
};

test('G-11 §7: the pick asks D-36 with `not`; `song: null` is empty, a failure (a 404 too) is an error', async () => {
	const asked = answer(200, { ok: true, data: { song: song('v') } });
	expect(await fetchPick('a b')).toEqual({ song: song('v') });
	expect(asked()).toBe('/api/room/surprise?not=a%20b');
	// #4961: the page's seed goes along.
	await fetchPick(null, undefined, 'valerie');
	expect(asked()).toBe('/api/room/surprise?seed=valerie');
	answer(200, { ok: true, data: { song: null } });
	expect(await fetchPick(null)).toEqual({ empty: true });
	answer(404, { ok: false, code: 'not_found', retryable: false });
	expect(await fetchPick(null)).toEqual({ error: true });
	answer(500, { ok: false, code: 'internal', retryable: true });
	expect(await fetchPick(null)).toEqual({ error: true });
	// A proxy's HTML page while core starts: the status decides, and it is not "too few".
	globalThis.fetch = (async () => new Response('<html>', { status: 503 })) as unknown as typeof fetch;
	expect(await fetchPick(null)).toEqual({ error: true });
	globalThis.fetch = (async () => {
		throw new Error('offline');
	}) as unknown as typeof fetch;
	expect(await fetchPick(null)).toEqual({ error: true });
});

test('Another with no other song keeps the card showing; with nothing showing, too few is the empty line', () => {
	const shown = { song: song('a') };
	// Exactly 3 qualify: D-36 counts the showing one out, so Another's 404 means "no other", not "none".
	expect(afterAnother(shown, { empty: true })).toBe(shown);
	expect(afterAnother(shown, { song: song('b') })).toEqual({ song: song('b') });
	expect(afterAnother(shown, { error: true })).toEqual({ error: true });
	expect(afterAnother(null, { empty: true })).toEqual({ empty: true });
	expect(afterAnother({ empty: true }, { empty: true })).toEqual({ empty: true });
});

test('#5968: a cold load waits out connecting, and an offline "too few" is asked again once online', () => {
	// Cold load: nothing asked while connecting, then the first pick once past it, online or not.
	expect(shouldAsk(null, false, 'connecting')).toBe(false);
	expect(shouldAsk(null, false, 'online')).toBe(true);
	expect(shouldAsk(null, false, 'offline')).toBe(true);
	// An offline empty line is asked again online, once: the server's own answer stands.
	expect(shouldAsk({ empty: true }, false, 'reconnecting')).toBe(false);
	expect(shouldAsk({ empty: true }, false, 'online')).toBe(true);
	expect(shouldAsk({ empty: true }, true, 'online')).toBe(false);
	// A card showing, or a server error, is never replaced by itself.
	expect(shouldAsk({ song: song('a') }, false, 'online')).toBe(false);
	expect(shouldAsk({ error: true }, true, 'online')).toBe(false);
});

test('G-11 §8: the copy', () => {
	expect(t.surprise.title).toBe('How about this?');
	expect(t.surprise.meta('Amy Winehouse', 2007)).toBe(`Amy Winehouse${SEP}2007`);
	expect(t.surprise.meta('Amy Winehouse')).toBe('Amy Winehouse');
	// keepDots keeps the catalogue's literal types, so the static type still reads " · ".
	expect<string>(t.surprise.added).toBe(`Added${SEP}see the line`);
	expect(t.surprise.empty).toBe('Not enough songs for a surprise yet.');
	expect(t.discover.surpriseLabel).toBe('No idea? Surprise me');
});
