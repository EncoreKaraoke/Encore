// PartyClient's timer slots (socket-timers.ts): one timeout per slot, armed again replaces it, and each id goes back
// to the clear that belongs with it.
import { expect, test } from 'bun:test';
import { SocketTimers } from '$lib/party/socket-timers';

function fakeClock() {
	let next = 0;
	const live = new Map<number, { fn: () => void; ms: number }>();
	return {
		setTimeoutFn: (fn: () => void, ms: number) => (live.set(++next, { fn, ms }), next),
		clearTimeoutFn: (id: unknown) => void live.delete(id as number),
		live,
		fire: () => [...live.entries()].forEach(([id, t]) => (live.delete(id), t.fn()))
	};
}

test('arming a slot again cancels the timeout it held; other slots keep theirs', () => {
	const clock = fakeClock();
	const timers = new SocketTimers(clock);
	const ran: string[] = [];
	timers.arm('retry', 500, () => ran.push('retry 1'));
	timers.arm('hb', 15_000, () => ran.push('hb'));
	timers.arm('retry', 1_000, () => ran.push('retry 2'));
	expect([...clock.live.values()].map((t) => t.ms).sort()).toEqual([1_000, 15_000]);
	clock.fire();
	expect(ran.sort()).toEqual(['hb', 'retry 2']);
});

test('disarm cancels one slot, clear cancels every slot', () => {
	const clock = fakeClock();
	const timers = new SocketTimers(clock);
	const ran: string[] = [];
	for (const slot of ['retry', 'hb', 'live', 'dial'] as const) timers.arm(slot, 10, () => ran.push(slot));
	timers.disarm('live');
	expect(clock.live.size).toBe(3);
	timers.clear();
	expect(clock.live.size).toBe(0);
	clock.fire();
	expect(ran).toEqual([]);
	// A slot cleared twice, or never armed, is a no-op.
	timers.disarm('dial');
	timers.clear();
});

test("with no pair passed, the page's own timers run it", async () => {
	const timers = new SocketTimers({});
	const fired = new Promise<string>((resolve) => timers.arm('dial', 1, () => resolve('dial')));
	expect(await fired).toBe('dial');
});
