// T-16 (§5, AT-03): the retry line, and PartyClient's `retryAt` that drives it over AR-25's backoff.
import '../party/svelte-module';
import { expect, test } from 'bun:test';
import type { PartySocket } from '$lib/party/client';
import { retryLine } from '$lib/tv/screens/offline';

const { PartyStore } = await import('$lib/party/store.svelte');
const { PartyClient, BACKOFF_MS } = await import('$lib/party/client');

test('the retry line counts whole seconds up to the attempt, then "Trying again now..."', () => {
	expect(retryLine(10_500, 10_000)).toBe('Trying again in 1 s');
	expect(retryLine(18_000, 10_000)).toBe('Trying again in 8 s');
	expect(retryLine(18_001, 10_000)).toBe('Trying again in 9 s');
	expect(retryLine(10_000, 10_000)).toBe('Trying again now...');
	expect(retryLine(null, 10_000)).toBe('Trying again now...');
});

test('AR-25: retryAt is the next attempt on the backoff, null while an attempt is in flight', () => {
	let now = 1_000_000;
	const timers: { fn: () => void; at: number }[] = [];
	const sockets: { onclose: ((e?: { code?: number }) => void) | null; close: () => void }[] = [];
	const store = new PartyStore();
	const client = new PartyClient({
		role: 'tv',
		store,
		connect: () => {
			const s = { onopen: null, onclose: null, onmessage: null, send: () => {}, close: () => {} };
			sockets.push(s);
			return s as unknown as PartySocket;
		},
		bindLifecycle: false,
		isVisible: () => true,
		isOnline: () => false,
		random: () => 0.5,
		now: () => now,
		setTimeoutFn: (fn, ms) => timers.push({ fn, at: now + ms }) - 1,
		clearTimeoutFn: (id) => void (timers[id as number] = { fn: () => {}, at: Infinity })
	});
	client.open();
	// Dialling: nothing waits.
	expect(store.retryAt).toBeNull();
	for (const step of BACKOFF_MS) {
		sockets.at(-1)!.onclose?.();
		// random 0.5 is no jitter, so the attempt is exactly the step away.
		expect(store.retryAt).toBe(now + step);
		now += step;
		const due = timers.find((x) => x.at === now)!;
		due.fn();
		expect(store.retryAt).toBeNull();
	}
	client.close();
});
