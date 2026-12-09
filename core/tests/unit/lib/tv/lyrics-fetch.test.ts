// #3837: T-04's lyrics read tries again after a blip, a core restart or a 5xx, with backoff, while the turn is on
// stage; only a 404 is a song with no lyrics.
import { describe, expect, test } from 'bun:test';
import type { LyricDoc } from '$lib/contract';
import { LYRICS_RETRY_MS, readAhead, readLyricDoc, retryWaiter, takeAhead } from '$lib/tv/stage/lyrics-fetch';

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

	test('a 200 whose body is not JSON is a blip: tried again with backoff, then the doc', async () => {
		const r = rig([() => new Response('<html>', { status: 200 }), ok]);
		expect(await r.read()).toEqual(DOC);
		expect(r.calls()).toBe(2);
		expect(r.waits).toEqual([LYRICS_RETRY_MS[0]]);
	});

	test('the reconnect short-cut ends a pending wait at once, and the read goes again', async () => {
		const { wait, now } = retryWaiter();
		let calls = 0;
		const get = (async () => (calls++ ? ok() : new Response('', { status: 503 }))) as unknown as typeof fetch;
		const started = performance.now();
		const read = readLyricDoc('/api/tv/turns/t1/lyrics?v=1', { gone: () => false, fetch: get, wait });
		await new Promise((r) => setTimeout(r, 0)); // the 503 is in and its 1 s wait pending
		now(); // the socket came back, well inside the 1 s wait
		expect(await read).toEqual(DOC);
		expect(calls).toBe(2);
		expect(performance.now() - started).toBeLessThan(LYRICS_RETRY_MS[0]);
		now(); // with no wait pending it does nothing
	});

	test('once the turn leaves the stage it stops and answers nothing', async () => {
		let left = false;
		const r = rig([() => ((left = true), new Response('', { status: 500 }))], () => left);
		expect(await r.read()).toBeNull();
		expect(r.calls()).toBe(1);
		expect(r.waits).toEqual([]);
	});
});

// T-03 starts the read of the turn it introduces; T-04 reuses it only for that same turn, song and URL.
describe('readAhead and takeAhead', () => {
	const FOR = { turnId: 't1', songId: 's1', src: '/api/tv/turns/t1/lyrics?v=1' };
	/** A fetch that keeps each call's abort signal. */
	function counting() {
		const signals: (AbortSignal | undefined)[] = [];
		const get = async (_src: string, init?: RequestInit) => (signals.push(init?.signal ?? undefined), ok());
		return { get, signals };
	}
	const wait = async () => {};

	test("T-04 reads the same turn's doc through the read started ahead, and makes no call of its own", async () => {
		const ahead = counting();
		const own = counting();
		readAhead(FOR, ahead.get);
		const doc = await readLyricDoc(FOR.src, { gone: () => false, wait, fetch: takeAhead(FOR, own.get) });
		expect(doc).toEqual(DOC);
		expect([ahead.signals.length, own.signals.length]).toEqual([1, 0]);
		expect(ahead.signals[0]!.aborted).toBe(false);
	});

	const others = [
		['another turn', { ...FOR, turnId: 't2' }],
		['another song', { ...FOR, songId: 's2' }],
		['a fixed URL', { ...FOR, src: '/api/tv/turns/t1/lyrics?v=2' }]
	] as const;
	for (const [what, other] of others)
		test(`for ${what}, T-04 reads its own, and the read ahead is dropped`, async () => {
			const ahead = counting();
			const own = counting();
			readAhead(FOR, ahead.get);
			await readLyricDoc(other.src, { gone: () => false, wait, fetch: takeAhead(other, own.get) });
			expect(own.signals.length).toBe(1);
			expect(ahead.signals[0]!.aborted).toBe(true);
		});

	test('a drop (a skip during T-03) aborts the read, and T-04 then reads its own', async () => {
		const ahead = counting();
		const own = counting();
		readAhead(FOR, ahead.get)();
		expect(ahead.signals[0]!.aborted).toBe(true);
		await readLyricDoc(FOR.src, { gone: () => false, wait, fetch: takeAhead(FOR, own.get) });
		expect(own.signals.length).toBe(1);
	});

	test('a drop after T-04 took the read does nothing to it', () => {
		const ahead = counting();
		const drop = readAhead(FOR, ahead.get);
		takeAhead(FOR, counting().get);
		drop();
		expect(ahead.signals[0]!.aborted).toBe(false);
	});

	test('a failed read ahead is a blip: the next try is a fetch of its own', async () => {
		const own = counting();
		readAhead(FOR, () => Promise.reject(new Error('offline')));
		const doc = await readLyricDoc(FOR.src, { gone: () => false, wait, fetch: takeAhead(FOR, own.get) });
		expect(doc).toEqual(DOC);
		expect(own.signals.length).toBe(1);
	});
});
