// #5160: a song's wait counts the jobs ahead of it on the box, and says nothing when any part is unknown.
import { test, expect } from 'bun:test';
import { ETA_OVERDUE, promiseOf, readyInSec } from '$lib/server/jobs/eta';

test('one slot: each queued song waits for everything ahead of it', () => {
	const got = readyInSec(
		[
			{ songId: 'a', leftSec: 120 },
			{ songId: 'b', makeSec: 400 },
			{ songId: 'c', makeSec: 400 }
		],
		1
	);
	expect([...got]).toEqual([
		['a', 120],
		['b', 520],
		['c', 920]
	]);
});

test('two slots: a queued song takes the slot that frees first', () => {
	const got = readyInSec(
		[
			{ songId: 'a', leftSec: 300 },
			{ songId: 'b', makeSec: 400 },
			{ songId: 'c', makeSec: 400 }
		],
		2
	);
	expect(got.get('b')).toBe(400); // the free slot
	expect(got.get('c')).toBe(700); // behind a
});

test('no history: the song and every song behind it on that slot say nothing', () => {
	const got = readyInSec(
		[
			{ songId: 'a', leftSec: 60 },
			{ songId: 'b', makeSec: null },
			{ songId: 'c', makeSec: 300 }
		],
		1
	);
	expect(got.get('a')).toBe(60);
	expect(got.get('b')).toBeNull();
	expect(got.get('c')).toBeNull();
});

test('a running song past its estimate, or with none, gives the songs behind it no figure', () => {
	for (const leftSec of [ETA_OVERDUE, null]) {
		const got = readyInSec(
			[
				{ songId: 'a', leftSec },
				{ songId: 'b', makeSec: 300 }
			],
			1
		);
		expect(got.get('a')).toBeNull();
		expect(got.get('b')).toBeNull();
	}
});

test('no worker: no queued song can say when', () => {
	expect(readyInSec([{ songId: 'b', makeSec: 300 }], 0).get('b')).toBeNull();
});

test('a queued song is overdue a minute past its promise, and a slower box cannot hide it', () => {
	const t0 = 1_000_000;
	let p = promiseOf(undefined, { sec: 300, ahead: 2 }, t0);
	expect(p.overdue).toBe(false);
	// The box slows: the figure grows, the promise does not.
	p = promiseOf(p.promise, { sec: 600, ahead: 1 }, t0 + 200_000);
	expect(p.promise!.at).toBe(t0 + 300_000);
	expect(promiseOf(p.promise, { sec: 200, ahead: 1 }, t0 + 360_000).overdue).toBe(false);
	expect(promiseOf(p.promise, { sec: 200, ahead: 1 }, t0 + 361_000).overdue).toBe(true);
	// A song ahead overran: no figure, and the promise still comes due.
	expect(promiseOf(p.promise, { sec: null, ahead: 1 }, t0 + 361_000).overdue).toBe(true);
});

test('a promise moves earlier with good news, and starts over when the line moves the song back', () => {
	const t0 = 1_000_000;
	const p = promiseOf(undefined, { sec: 600, ahead: 1 }, t0).promise;
	expect(promiseOf(p, { sec: 100, ahead: 1 }, t0).promise!.at).toBe(t0 + 100_000);
	const back = promiseOf(p, { sec: 900, ahead: 3 }, t0 + 700_000);
	expect(back.promise!.at).toBe(t0 + 1_600_000);
	expect(back.overdue).toBe(false);
});
