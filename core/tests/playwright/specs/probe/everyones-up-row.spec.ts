// "Everyone's up" (proposal 41, PR 1), in a real room: a TV and two phones. Maya is singing; Theo's song waits.
// Theo marks his song the room's with `turn.for-room` on his own phone's socket, the server holds the label, and he
// takes it back. Then what owner-only means, by hand on Maya's own socket: she is refused on Theo's song, signed in as
// the admin too (D-02), and the host gets no extra right (DL-OWN-05); and nobody may flip the song on stage. The turn
// never moves. The old Queue tab's Everyone chip went with `/queue`, and the line (H-02) has no control for it, so the
// op is sent as that chip sent it; the TV's side is p41-everyones-up.spec.ts.
// See docs/FRONTEND.md § Everyone's up and docs/SERVER.md § The for-room op.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { HELLO, legacyEvents } from '../../world/frames';
import { queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';
import type { QueueEntry } from '$lib/contract';

const SECS = 60;
test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }] });

/** The server's queue, from a probe socket's hello, so an assertion reads what the hub committed, not a phone's guess. */
async function serverQueue(baseURL: string): Promise<QueueEntry[]> {
	return new Promise((resolve, reject) => {
		const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=probe`);
		const timer = setTimeout(() => reject(new Error('no queue:sync within 5 s')), 5_000);
		ws.onopen = () => ws.send(HELLO);
		ws.onmessage = (ev: MessageEvent) => {
			for (const e of legacyEvents(ev.data) as { type: string; entries?: QueueEntry[] }[]) {
				if (e.type !== 'queue:sync') continue;
				clearTimeout(timer);
				ws.close();
				resolve(e.entries ?? []);
				return;
			}
		};
		ws.onerror = () => reject(new Error(`websocket error against ${baseURL}`));
	});
}

/** Pass a phone's own app socket through, so a frame sent on it carries that phone's cookies exactly as its app's do,
 *  and collect what the server rejects on it. Re-wired on every reconnect (a reload after signing in as the host);
 *  `sockets` counts them, so a caller can wait for the new one. */
async function tap(page: Page) {
	const wire = { send: (_m: string) => {}, rejects: [] as string[], sockets: 0 };
	await page.routeWebSocket(/\/ws/, (ws) => {
		const server = ws.connectToServer();
		wire.send = (m) => server.send(m);
		wire.sockets++;
		server.onMessage((m) => {
			for (const e of legacyEvents(m) as { type: string; reason?: string }[])
				if (e.type === 'op:reject') wire.rejects.push(e.reason ?? '');
			ws.send(m);
		});
		ws.onMessage((m) => server.send(m));
	});
	let n = 0;
	const forRoom = (id: string, on: boolean) =>
		wire.send(
			JSON.stringify({
				type: 'queue:command',
				command: { clientOpId: `probe-${Date.now()}-${++n}`, op: { op: 'turn.for-room', id, on } }
			})
		);
	return { wire, forRoom };
}

test('Theo makes his song everyone’s and takes it back; a guest cannot, nor the host (DL-OWN-05), and the stage is off limits', async ({
	world
}) => {
	test.setTimeout(4 * 60_000);
	const worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		for (const q of ['caroline', 'believin']) await readySong(world, maya, q);
		const mayaSocket = await tap(maya);
		const theoSocket = await tap(theo);
		// A route catches only sockets opened after it: reload, so each app socket is the tapped one.
		for (const p of [maya, theo]) await p.reload();
		const tv = await world.openTv();
		await queueReady(maya, 'caroline');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).toBeTruthy();
		// Paused, so Maya's song holds the stage for the whole probe.
		await sendPlayerCommand(maya, { cmd: 'pause' });
		await queueReady(theo, 'believin');
		await expect.poll(() => theoSocket.wire.sockets).toBeGreaterThan(0);

		const queue = await serverQueue(world.baseURL);
		const playing = (await serverPlayback(world.baseURL)).state.currentEntryId!;
		const theos = queue.find((e) => e.status === 'queued')!;
		expect(theos).toBeTruthy();
		const flag = async () => (await serverQueue(world.baseURL)).find((e) => e.id === theos.id)?.forRoom ?? false;
		const order = async () => (await serverQueue(world.baseURL)).map((e) => `${e.id}:${e.rotationSeq}:${e.singerId}`);
		const before = await order();

		// Theo marks it: the server holds it, and nothing moved.
		theoSocket.forRoom(theos.id, true);
		await expect.poll(flag).toBe(true);
		expect(theoSocket.wire.rejects).toEqual([]);
		expect(await order()).toEqual(before);

		// ...and takes it back.
		theoSocket.forRoom(theos.id, false);
		await expect.poll(flag).toBe(false);
		expect(theoSocket.wire.rejects).toEqual([]);
		expect(await order()).toEqual(before);

		// OWNER-ONLY, part 1: Maya, by hand on her own socket (an old tab, or a curious one). Refused.
		mayaSocket.forRoom(theos.id, true);
		await expect.poll(() => mayaSocket.wire.rejects).toEqual(['only the singer can change this entry']);
		expect(await flag()).toBe(false);

		// Part 2: an admin session is no bypass (D-02, API-07): signed in as the admin, she is refused all the same.
		await world.becomeHost(maya);
		const socketsBefore = mayaSocket.wire.sockets;
		await maya.reload();
		await expect.poll(() => mayaSocket.wire.sockets, { timeout: 15_000 }).toBeGreaterThan(socketsBefore);
		const before2 = mayaSocket.wire.rejects.length;
		mayaSocket.forRoom(theos.id, true);
		await expect.poll(() => mayaSocket.wire.rejects.length).toBeGreaterThan(before2);
		expect(mayaSocket.wire.rejects.at(-1)).toBe('only the singer can change this entry');
		expect(await flag()).toBe(false);

		// Part 3: the song on stage is nobody's to flip, the host's own included.
		mayaSocket.forRoom(playing, true);
		await expect.poll(() => mayaSocket.wire.rejects.at(-1)).toBe('that song is not waiting');
		expect((await serverQueue(world.baseURL)).find((e) => e.id === playing)?.forRoom ?? false).toBe(false);
		expect((await serverPlayback(world.baseURL)).state.currentEntryId).toBe(playing);
		expect(await order()).toEqual(before);
		await expect(tv.locator('body')).toBeVisible();
	} finally {
		await worker.stop();
	}
});
