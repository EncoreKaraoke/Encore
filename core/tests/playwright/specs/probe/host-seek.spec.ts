// A phone that becomes host mid-session can seek at once (#1495). The server reads the host cookie at the socket's
// upgrade, so the room socket opens as a guest's FIRST, then the key is typed on /host, and the Queue sheet's seek bar
// must move the room's song with no reload in between.
import type { WebSocket as PwSocket } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { TEST_HOST_KEY } from '../../world/core';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

test('a phone that unlocks the host key mid-session seeks from the Queue sheet at once', async ({ world }) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const theo = await world.openPhone('Theo');
		await readySong(world, theo, 'caroline');
		await world.openTv();
		await queueReady(theo, 'caroline');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(true);
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec).toBeGreaterThan(0);
		await sendPlayerCommand(theo, { cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);

		// The room socket is up, as a guest's, before the key goes in.
		const sockets: PwSocket[] = [];
		theo.on('websocket', (ws) => {
			if (ws.url().includes('role=phone')) sockets.push(ws);
		});
		const guestSocket = theo.waitForEvent('websocket', (ws) => ws.url().includes('role=phone'));
		await theo.goto('/host?next=/');
		await (await guestSocket).waitForEvent('framereceived');
		await theo.locator('#host-key').fill(TEST_HOST_KEY);
		await theo.getByRole('button', { name: 'Unlock' }).click();
		await theo.waitForURL((u) => u.pathname === '/');
		// The unlock redialled: a second room socket, with no page load in between.
		await expect.poll(() => sockets.length).toBeGreaterThanOrEqual(2);

		await theo.getByRole('button', { name: 'Queue', expanded: false }).click();
		const seek = theo.getByRole('dialog', { name: 'Queue' }).getByRole('slider', { name: 'Seek' });
		await expect(seek).toBeVisible();
		// Paused, so only the seek can move the playhead: a whole second at least 2 s away from it.
		const max = Number(await seek.getAttribute('max'));
		const now = (await serverPlayback(world.baseURL)).state.positionSec;
		const target = now >= 3 ? 1 : max - 1;
		expect(Math.abs(target - now), `a seek target away from ${now} s in a ${max} s song`).toBeGreaterThanOrEqual(2);
		await seek.fill(String(target));
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec).toBe(target);
	} finally {
		await worker.stop();
	}
});
