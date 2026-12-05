// #2771: the new TV's server clock: a ping burst then one every 30 s, and core's time from the least-queued pong.
import '../party/svelte-module';
import { expect, test } from 'bun:test';
import type { ServerClockDeps } from '$lib/tv/server-clock.svelte';

const { createServerClock, PING_BURST, PING_BURST_GAP_MS, PING_EVERY_MS } = await import('$lib/tv/server-clock.svelte');

function world() {
	let now = 1_000_000;
	const timers: { fn: () => void; ms: number; live: boolean }[] = [];
	const deps: ServerClockDeps = {
		now: () => now,
		setTimeout: (fn, ms) => timers.push({ fn, ms, live: true }) - 1,
		clearTimeout: (id) => void (timers[id as number]!.live = false)
	};
	const fire = () => {
		const t = timers.findLast((x) => x.live)!;
		t.live = false;
		now += t.ms;
		t.fn();
	};
	return { clock: createServerClock(deps), timers, fire, tick: (ms: number) => void (now += ms), now: () => now };
}

test('a burst of pings a quarter-second apart, then one every 30 s; stop ends it', () => {
	const w = world();
	const sent: number[] = [];
	const stop = w.clock.start((e) => void sent.push(e.t0));
	for (let k = 1; k < PING_BURST + 2; k++) w.fire();
	expect(sent).toHaveLength(PING_BURST + 2);
	expect(w.timers.map((t) => t.ms).slice(0, PING_BURST + 1)).toEqual([
		...Array(PING_BURST - 1).fill(PING_BURST_GAP_MS),
		PING_EVERY_MS,
		PING_EVERY_MS
	]);
	stop();
	expect(w.timers.some((t) => t.live)).toBe(false);
});

test("core's time: this page's clock until the first pong, then the least-queued sample's offset", () => {
	const w = world();
	expect(w.clock.offsetMs).toBeNull();
	expect(w.clock.now()).toBe(w.now());
	// Core is 4 s ahead. A slow round trip (400 ms) and a quick one (20 ms): the quick one wins.
	let t0 = w.now();
	w.tick(400);
	w.clock.pong(t0, t0 + 200 + 4_000 + 50);
	t0 = w.now();
	w.tick(20);
	w.clock.pong(t0, t0 + 10 + 4_000);
	expect(w.clock.offsetMs).toBe(4_000);
	expect(w.clock.now()).toBe(w.now() + 4_000);
});

test("core's monotonic time (T-14's tv:clock): the wall offset until a pong carries serverAt, then its own", () => {
	const w = world();
	const t0 = w.now();
	w.tick(20);
	w.clock.pong(t0, t0 + 10 + 4_000);
	expect(w.clock.core()).toBe(w.now() + 4_000);
	w.clock.pong(w.now(), w.now() + 4_000, w.now() + 3_000);
	expect(w.clock.core()).toBe(w.now() + 3_000);
	expect(w.clock.now()).toBe(w.now() + 4_000);
});
