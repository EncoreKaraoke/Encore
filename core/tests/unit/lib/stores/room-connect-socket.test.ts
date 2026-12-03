import { afterEach, expect, test } from 'bun:test';
import { cleanup, JOINED, NETWORK_DOWN, room, stub } from './room-connect-harness';

afterEach(cleanup);

test('once the message is up, a party that comes back is noticed within about 1.5 s', async () => {
	// No `online` here: a captive portal or a restarting server never fires one.
	const t0 = Date.now();
	const r = room([() => (Date.now() - t0 < 4000 ? NETWORK_DOWN() : JOINED())]);
	await r.link.connect();
	expect(r.seen).toEqual(['checking', 'unreachable', 'joined']);
	expect(Date.now() - t0, 'still "can\'t reach" over a party that answers').toBeLessThan(5600);
}, 10_000);

test('a socket that never comes up gets the cue after 3 s', async () => {
	const r = room([JOINED]);
	stub('location', { protocol: 'http:', host: '127.0.0.1:9' }); // nothing listens there
	await r.link.connect();
	await Bun.sleep(2800);
	expect(r.link.offline).toBe(false);
	await Bun.sleep(400);
	expect(r.link.offline).toBe(true);
}, 10_000);

test('a quick answer never flashes unreachable', async () => {
	const r = room([() => new Response('', { status: 503 }), JOINED]);
	await r.link.connect();
	await Bun.sleep(3100);
	expect(r.seen).toEqual(['checking', 'joined']);
}, 10_000);

test('closing the link while it is still asking stops the asking', async () => {
	const r = room([NETWORK_DOWN]);
	const done = r.link.connect();
	await Bun.sleep(100);
	const asked = r.asked(); // one ask is out and failed; the retry is waiting
	r.link.close();
	await done;
	await Bun.sleep(1200);
	expect(r.asked(), 'asked again after close()').toBe(asked);
	expect(r.sockets()).toBe(0);
});
