import { afterEach, expect, test } from 'bun:test';
import { UNREACHABLE_AFTER_MS } from '$lib/stores/room';
import { cleanup, JOINED, NETWORK_DOWN, room } from './room-connect-harness';

afterEach(cleanup);

test('a network that stays down past 3 s says unreachable, keeps asking, and joins on one socket', async () => {
	// Asks at 0, 0.25, 0.75, 1.75 and 2.75 s fail; the 6th, at 4.25 s, answers.
	const answers = [...Array(5).fill(NETWORK_DOWN), JOINED];
	const r = room(answers);
	const done = r.link.connect();
	// The owner's 3 s, written out: the constant is what is under test, so the test does not read it back.
	expect(UNREACHABLE_AFTER_MS).toBe(3000);
	await Bun.sleep(2800);
	expect(r.link.status, 'said unreachable before the owner’s 3 s').toBe('checking');
	await Bun.sleep(400);
	expect(r.link.status).toBe('unreachable');
	await done;
	expect(r.link.status).toBe('joined');
	expect(r.seen).toEqual(['checking', 'unreachable', 'joined']);
	expect(r.asked()).toBe(answers.length);
	// A later connect() — a remount, a tab tap — is still the no-op it always was.
	await r.link.connect();
	await Bun.sleep(100);
	expect(r.sockets()).toBe(1);
}, 10_000);

test('a blip that ends at 2.5 s is caught before the message, not after it', async () => {
	const t0 = Date.now();
	const r = room([() => (Date.now() - t0 < 2500 ? NETWORK_DOWN() : JOINED())]);
	await r.link.connect();
	expect(Date.now() - t0, 'joined only after the 3 s message would have shown').toBeLessThan(3000);
	expect(r.seen).toEqual(['checking', 'joined']);
}, 10_000);

test('an ask still in flight at 3 s gets to answer before the message shows', async () => {
	// The network is back at 2.6 s, but the round trip that finds out takes 600 ms and lands after the 3 s mark.
	const t0 = Date.now();
	const r = room([() => (Date.now() - t0 < 2600 ? NETWORK_DOWN() : Bun.sleep(600).then(JOINED))]);
	await r.link.connect();
	expect(Date.now() - t0).toBeGreaterThan(3000);
	expect(r.seen, 'the message flashed for one round trip').toEqual(['checking', 'joined']);
}, 10_000);

test('after the message, the network coming back is asked at once, not waited out', async () => {
	// A plain Wi-Fi drop fires `online` when it comes back; the next 1.5 s retry must not stand between the two.
	const t0 = Date.now();
	const r = room([() => (Date.now() - t0 < 4500 ? NETWORK_DOWN() : JOINED())]);
	const done = r.link.connect();
	await Bun.sleep(4600); // the asks at 2.75 and 4.25 s failed; the next is due at 5.75 s
	window.dispatchEvent(new Event('online'));
	await done;
	expect(r.seen).toEqual(['checking', 'unreachable', 'joined']);
	expect(Date.now() - t0, 'waited out the retry after `online`').toBeLessThan(5100);
}, 10_000);
