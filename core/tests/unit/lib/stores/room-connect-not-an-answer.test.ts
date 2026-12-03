import { afterEach, expect, test } from 'bun:test';
import { RoomLink } from '$lib/stores/room';
import { cleanup, JOINED, NETWORK_DOWN, restore, room, stub } from './room-connect-harness';

afterEach(cleanup);

// A captive portal or hotel login page answers 200 to every URL; a broken proxy may answer 200 with no singer.
for (const [what, body] of [
	['an HTML login page', () => new Response('<html>Sign in to Hotel Wi-Fi</html>', { status: 200 })],
	['{"singer": null}', () => Response.json({ singer: null })],
	['a singer with no string id', () => Response.json({ singer: { id: 5, displayName: 'Maya' } })]
] as const) {
	test(`a 200 with ${what} is not an answer: unreachable, still asking, and joined once the network is back`, async () => {
		const t0 = Date.now();
		const r = room([() => (Date.now() - t0 < 3500 ? body() : JOINED())]);
		const done = r.link.connect();
		await Bun.sleep(3200);
		expect(r.link.status).toBe('unreachable');
		await done;
		expect(r.link.status).toBe('joined');
		expect(r.seen).toEqual(['checking', 'unreachable', 'joined']);
		await Bun.sleep(150); // the socket's upgrade lands
		expect(r.sockets()).toBe(1);
	}, 10_000);
}

test('the placeholder waits out the grace, so a quick answer paints no shell at all', async () => {
	const quick = room([() => new Response('', { status: 401 })]);
	let shown = false;
	quick.link.subscribe(() => (shown ||= quick.link.placeholder));
	await quick.link.connect();
	await Bun.sleep(400);
	expect(shown, 'a 401 inside the grace painted the placeholder').toBe(false);

	const slow = room([NETWORK_DOWN, NETWORK_DOWN, NETWORK_DOWN, JOINED]); // answers at 0.75 s
	const done = slow.link.connect();
	await Bun.sleep(200);
	expect(slow.link.placeholder, 'shown inside the grace').toBe(false);
	await Bun.sleep(250);
	expect(slow.link.placeholder, 'not shown past the grace').toBe(true);
	await done;
	expect(slow.link.placeholder, 'still shown once joined').toBe(false);
});

test('"Reconnecting…" is for a socket that dropped, not for the handshake of every cold load', async () => {
	let open: { close(): void } | undefined;
	const server = Bun.serve({
		port: 0,
		fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response('no', { status: 404 })),
		websocket: { open: (ws) => void (open = ws), message() {} }
	});
	restore.push(() => server.stop(true));
	stub('window', new EventTarget());
	stub('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
	stub('location', { protocol: 'http:', host: `127.0.0.1:${server.port}` });
	stub('fetch', (url: string | URL) =>
		Promise.resolve(String(url).startsWith('/api/me') ? JOINED() : Response.json({ library: [] }))
	);
	const link = new RoomLink();
	restore.push(() => link.close());
	let flashed = false;
	link.subscribe(() => (flashed ||= link.offline));
	await link.connect();
	for (let t = 0; t < 40 && !link.connected; t++) await Bun.sleep(25);
	expect(link.connected).toBe(true);
	expect(flashed, 'the cold-load handshake showed the cue').toBe(false);
	open!.close();
	for (let t = 0; t < 40 && link.connected; t++) await Bun.sleep(10);
	expect(link.offline, 'a real drop showed no cue').toBe(true);
	for (let t = 0; t < 60 && !link.connected; t++) await Bun.sleep(25);
	expect(link.offline, 'the cue outlived the reconnect').toBe(false);
});
