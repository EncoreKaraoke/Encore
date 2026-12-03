import { afterEach, expect, test } from 'bun:test';
import { cleanup, JOINED, NETWORK_DOWN, room, stub } from './room-connect-harness';

afterEach(cleanup);

test('a request that never returns is cut off and asked again', async () => {
	// Answers only by honouring the abort signal, like a request to a box that took the SYN and went quiet.
	const hang = (init?: RequestInit) =>
		new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)));
	const r = room([JOINED]);
	const answered = globalThis.fetch;
	let first = true;
	stub('fetch', (url: string | URL, init?: RequestInit) => {
		if (String(url).startsWith('/api/me') && first) {
			first = false;
			return hang(init);
		}
		return answered(url, init);
	});
	const done = r.link.connect();
	// The hung ask is still in flight at 3 s; it gets IN_FLIGHT_GRACE_MS, not its whole 5 s timeout.
	await Bun.sleep(4300);
	expect(r.link.status, 'a hung ask held the message back past 4 s').toBe('unreachable');
	await done;
	expect(r.link.status).toBe('joined');
	expect(r.seen).toEqual(['checking', 'unreachable', 'joined']);
}, 10_000);

test('an ask in flight at 3 s that then fails shows the message at once', async () => {
	const t0 = Date.now();
	const r = room([() => (Date.now() - t0 < 2600 ? NETWORK_DOWN() : Bun.sleep(600).then(NETWORK_DOWN))]);
	void r.link.connect();
	await Bun.sleep(3600); // the slow ask failed at about 3.35 s
	expect(r.link.status).toBe('unreachable');
}, 10_000);

test('coming back to the page after the message is asked at once, not waited out', async () => {
	// A captive portal never fires `online`; the guest signs in elsewhere and returns to the browser.
	const t0 = Date.now();
	const r = room([() => (Date.now() - t0 < 4500 ? NETWORK_DOWN() : JOINED())]);
	const done = r.link.connect();
	await Bun.sleep(4600); // the asks at 2.75 and 4.25 s failed; the next is due at 5.75 s
	const doc = document as unknown as { visibilityState: string };
	doc.visibilityState = 'hidden'; // going away is not coming back
	document.dispatchEvent(new Event('visibilitychange'));
	await Bun.sleep(150);
	expect(r.link.status, 'asked when the page went away').toBe('unreachable');
	doc.visibilityState = 'visible';
	document.dispatchEvent(new Event('visibilitychange'));
	await done;
	expect(r.seen).toEqual(['checking', 'unreachable', 'joined']);
	expect(Date.now() - t0, 'waited out the retry after the page came back').toBeLessThan(5300);
}, 10_000);
