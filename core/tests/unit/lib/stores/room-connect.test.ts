import { afterEach, expect, test } from 'bun:test';
import { cleanup, JOINED, NETWORK_DOWN, room } from './room-connect-harness';

afterEach(cleanup);

test('a 401 is the one answer that means not joined', async () => {
	const r = room([() => new Response('', { status: 401 })]);
	await r.link.connect();
	expect(r.link.status).toBe('not-joined');
	expect(r.link.me).toBeNull();
	expect(r.asked()).toBe(1);
	expect(r.sockets()).toBe(0);
});

test('a 502 is asked again, and the phone lands joined without ever being "not joined"', async () => {
	const r = room([() => new Response('bad gateway', { status: 502 }), JOINED]);
	const done = r.link.connect();
	await Bun.sleep(50); // the first answer is in and the retry is waiting
	expect(r.link.status).toBe('checking');
	await done;
	expect(r.link.status).toBe('joined');
	expect(r.link.me?.displayName).toBe('Maya');
	expect(r.seen).toEqual(['checking', 'joined']);
	expect(r.asked()).toBe(2);
});

test('a server that stays down is not hammered: after 3 s, asks 1.4 s apart or more, at most 9 in 15 s', async () => {
	const at: number[] = [];
	const t0 = Date.now();
	const r = room([
		() => {
			at.push(Date.now() - t0);
			return NETWORK_DOWN();
		}
	]);
	void r.link.connect();
	await Bun.sleep(15_000);
	r.link.close();
	const late = at.filter((t) => t >= 3000);
	expect(late.length, `asked at ${at.join(', ')} ms`).toBeLessThanOrEqual(9);
	expect(late.length, 'stopped asking after the 3 s mark').toBeGreaterThanOrEqual(1);
	for (let k = 1; k < late.length; k++)
		expect(late[k]! - late[k - 1]!, `asked at ${at.join(', ')} ms`).toBeGreaterThanOrEqual(1400);
}, 20_000);

test('a 4xx other than 401 is not "not joined": a proxy or a portal said it, not the room', async () => {
	const r = room([() => new Response('not found', { status: 404 }), JOINED]);
	await r.link.connect();
	expect(r.seen).toEqual(['checking', 'joined']);
	expect(r.asked()).toBe(2);
});
