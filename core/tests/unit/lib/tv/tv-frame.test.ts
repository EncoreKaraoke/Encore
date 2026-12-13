import { expect, test } from 'bun:test';
import { tvFrame, type FrameHooks } from '$lib/tv/tv-frame';
import { OneShot, watchOutage, type Timers } from '$lib/tv/tv-timers';
import { OFFLINE_SCREEN_MS } from '$lib/tv/screen-of';
import type { ServerFrame } from '$lib/party/types';

// #5463: TvApp's socket frames and timers, out of the component.

function hooks() {
	const calls: unknown[][] = [];
	const h: FrameHooks = {
		onChime: () => calls.push(['chime']),
		onClock: (r) => calls.push(['clock', r]),
		onReload: (f) => calls.push(['reload', f]),
		onPong: (...a) => calls.push(['pong', ...a]),
		now: () => 42
	};
	return { h, calls };
}
const frame = (f: object) => f as unknown as ServerFrame;

test('a frame asks the page for its Reload alone, else a chime, a pong or a relayed clock', () => {
	const { h, calls } = hooks();
	const reload = frame({ t: 'event', e: { kind: 'tv.reload', id: 'r1' } });
	tvFrame(reload, h);
	tvFrame(frame({ type: 'tv:chime' }), h);
	tvFrame(frame({ type: 'tv:pong', t0: 1, wallAt: 2, serverAt: 3 }), h);
	tvFrame(frame({ type: 'tv:clock', entryId: 'e1', positionSec: 9.5, serverAt: 7 }), h);
	expect(calls).toEqual([
		['reload', reload],
		['chime'],
		['pong', 1, 2, 3],
		['clock', { clock: { entryId: 'e1', positionSec: 9.5, serverAt: 7 }, at: 42 }]
	]);
});

test('a pong or a clock missing its fields, or any other frame, asks nothing', () => {
	const { h, calls } = hooks();
	tvFrame(frame({ type: 'tv:pong', t0: 1 }), h);
	tvFrame(frame({ type: 'tv:clock', entryId: 'e1', positionSec: 1 }), h);
	tvFrame(frame({ t: 'event', e: { kind: 'notice' } }), h);
	tvFrame(frame({ t: 'delta' }), h);
	expect(calls).toEqual([]);
});

function fakeTimers(start = 1_000) {
	let now = start;
	const due: { at: number; fn: () => void; id: number }[] = [];
	let next = 0;
	const t: Timers = {
		now: () => now,
		setTimeout: (fn, ms) => {
			const id = ++next;
			due.push({ at: now + ms, fn, id });
			return id as unknown as ReturnType<typeof setTimeout>;
		},
		clearTimeout: (id) => {
			const i = due.findIndex((d) => d.id === (id as unknown as number));
			if (i >= 0) due.splice(i, 1);
		}
	};
	const advance = (ms: number) => {
		now += ms;
		for (const d of due.filter((d) => d.at <= now)) {
			due.splice(due.indexOf(d), 1);
			d.fn();
		}
	};
	return { t, advance, pending: () => due.length };
}

test("TVS-06: T-16's outage time is told once past its threshold, from the first drop, and online clears it", () => {
	const { t, advance } = fakeTimers();
	const down = { since: null as number | null };
	const told: number[] = [];
	const set = (ms: number) => told.push(ms);
	const stop = watchOutage('reconnecting', down, set, t);
	advance(1_000);
	stop?.();
	// A `reconnecting` → `offline` flip is the same outage: its threshold still counts from the drop (AT-1).
	watchOutage('offline', down, set, t);
	advance(OFFLINE_SCREEN_MS - 1_000);
	expect(told).toEqual([]);
	advance(1);
	expect(told).toEqual([OFFLINE_SCREEN_MS + 1]);
	expect(watchOutage('online', down, set, t)).toBeUndefined();
	expect(told.at(-1)).toBe(0);
	expect(down.since).toBeNull();
	// `full` (T-15) is closed on purpose: no outage.
	expect(watchOutage('full', down, set, t)).toBeUndefined();
});

test('a one-shot keeps one timeout: a new one or a clear drops the one before', () => {
	const { t, advance, pending } = fakeTimers();
	const s = new OneShot(t);
	const fired: string[] = [];
	s.set(100, () => fired.push('a'));
	s.set(100, () => fired.push('b'));
	expect(pending()).toBe(1);
	advance(100);
	s.set(50, () => fired.push('c'));
	s.clear();
	advance(100);
	expect(fired).toEqual(['b']);
});
