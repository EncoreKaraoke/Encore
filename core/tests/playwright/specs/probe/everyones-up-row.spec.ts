// "Everyone's up" (proposal 41, PR 1), in a real room: a TV and two phones. Maya is singing; Theo's song waits.
// Theo marks his song the room's with `turn.for-room` on his own phone's socket, the server holds the label, and he
// takes it back. Then what owner-only means, by hand on Maya's own socket: she is refused on Theo's song, signed in as
// the admin too (D-02), and the host gets no extra right (DL-OWN-05); and nobody may flip the song on stage. The turn
// never moves. The ops are sent raw, to reach what the app never offers (the line row's ⋯ is the singer's own
// control, line-for-room.spec.ts); the TV's side is p41-everyones-up.spec.ts.
// See docs/FRONTEND.md § Everyone's up and docs/SERVER.md § The for-room op.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { serverRoom } from '../../world/frames';
import { queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

const SECS = 60;
test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }] });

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
			// Only this probe's own rejects: the app's commands on the same socket carry opIds of their own.
			const f = JSON.parse(String(m)) as { t?: string; opId?: string; code?: string };
			if (f.t === 'reject' && f.opId?.startsWith('probe-')) wire.rejects.push(f.code ?? '');
			ws.send(m);
		});
		ws.onMessage((m) => server.send(m));
	});
	let n = 0;
	const forRoom = (turnId: string, on: boolean) =>
		wire.send(
			JSON.stringify({ t: 'cmd', opId: `probe-${Date.now()}-${++n}`, op: { op: 'turn.for-room', turnId, on } })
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

		const queue = (await serverRoom(world.baseURL)).turns;
		const playing = (await serverPlayback(world.baseURL)).state.currentEntryId!;
		const theos = queue.find((t) => t.status === 'queued')!;
		expect(theos).toBeTruthy();
		const flag = async () => (await serverRoom(world.baseURL)).turns.find((t) => t.id === theos.id)?.forRoom ?? false;
		const order = async () =>
			(await serverRoom(world.baseURL)).turns.map((t) => `${t.id}:${t.place}:${t.singer.singerId}`);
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
		await expect.poll(() => mayaSocket.wire.rejects).toEqual(['not_yours']);
		expect(await flag()).toBe(false);

		// Part 2: an admin session is no bypass (D-02, API-07): signed in as the admin, she is refused all the same.
		await world.becomeHost(maya);
		const socketsBefore = mayaSocket.wire.sockets;
		await maya.reload();
		await expect.poll(() => mayaSocket.wire.sockets, { timeout: 15_000 }).toBeGreaterThan(socketsBefore);
		const before2 = mayaSocket.wire.rejects.length;
		mayaSocket.forRoom(theos.id, true);
		await expect.poll(() => mayaSocket.wire.rejects.length).toBeGreaterThan(before2);
		expect(mayaSocket.wire.rejects.at(-1)).toBe('not_yours');
		expect(await flag()).toBe(false);

		// Part 3: the song on stage is nobody's to flip, the host's own included.
		mayaSocket.forRoom(playing, true);
		await expect.poll(() => mayaSocket.wire.rejects.at(-1)).toBe('stale');
		const stage = (await serverRoom(world.baseURL)).now;
		expect(stage?.turnId).toBe(playing);
		expect(stage?.forRoom ?? false).toBe(false);
		expect((await serverPlayback(world.baseURL)).state.currentEntryId).toBe(playing);
		expect(await order()).toEqual(before);
		await expect(tv.locator('body')).toBeVisible();
	} finally {
		await worker.stop();
	}
});
