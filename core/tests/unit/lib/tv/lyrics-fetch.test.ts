// #3837: T-04's lyrics read tries again after a blip, a core restart or a 5xx, with backoff, while the turn is on
// stage; only a 404 (or a doc that isn't JSON) is a song with no lyrics.
import { describe, expect, test } from 'bun:test';
import type { LyricDoc } from '$lib/contract';
import { LYRICS_RETRY_MS, readLyricDoc } from '$lib/tv/stage/lyrics-fetch';

// Opaque to the read: it hands back whatever JSON the route served.
const DOC = { lines: [{ text: 'Sweet Caroline', start: 0, end: 1 }] } as unknown as LyricDoc;
const ok = () => new Response(JSON.stringify(DOC), { status: 200 });

/** A fetch that answers `script` in order (a thrown network error, a status, or a doc), and the waits asked for. */
function rig(script: (() => Response | Promise<never>)[], gone = () => false) {
	const waits: number[] = [];
	let calls = 0;
	const get = (async () => script[Math.min(calls++, script.length - 1)]!()) as unknown as typeof fetch;
	return {
		read: () =>
			readLyricDoc('/api/tv/turns/t1/lyrics?v=1', { gone, fetch: get, wait: async (ms) => void waits.push(ms) }),
		waits,
		calls: () => calls
	};
}

describe('readLyricDoc', () => {
	test('a first fetch that fails, then one that succeeds, ends with the doc', async () => {
		const r = rig([() => Promise.reject(new TypeError('Failed to fetch')), ok]);
		expect(await r.read()).toEqual(DOC);
		expect(r.calls()).toBe(2);
		expect(r.waits).toEqual([LYRICS_RETRY_MS[0]]);
	});

	test('a core restart (503 starting, then 502) is waited out with growing backoff, capped', async () => {
		const down = Array.from({ length: 7 }, (_, i) => () => new Response('', { status: i % 2 ? 502 : 503 }));
		const r = rig([...down, ok]);
		expect(await r.read()).toEqual(DOC);
		expect(r.waits).toEqual([1_000, 2_000, 4_000, 8_000, 15_000, 15_000, 15_000]);
	});

	test('only a 404 is a song with no lyrics, and it is not tried again', async () => {
		const r = rig([() => new Response('', { status: 404 }), ok]);
		expect(await r.read()).toBe('none');
		expect(r.calls()).toBe(1);
	});

	test('a doc that is not JSON is a song with no lyrics', async () => {
		const r = rig([() => new Response('<html>', { status: 200 })]);
		expect(await r.read()).toBe('none');
	});

	test('once the turn leaves the stage it stops and answers nothing', async () => {
		let left = false;
		const r = rig([() => ((left = true), new Response('', { status: 500 }))], () => left);
		expect(await r.read()).toBeNull();
		expect(r.calls()).toBe(1);
		expect(r.waits).toEqual([]);
	});
});
