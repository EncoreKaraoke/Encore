// The Queue sheet's seek bar moves the room's song (#1475). Since D-02 (#2332) seeking someone else's song is the
// room's `playback` control, open to any joined guest with no host key, and the singer's own song gives the sheet's
// head to their card away from /queue (no bar there). So a guest who is not singing seeks Theo's song from `/`.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { openSheet, queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

test('a guest seeks the song on stage from the Queue sheet, with no host key', async ({ world }) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		await readySong(world, theo, 'caroline');
		await world.openTv();
		await queueReady(theo, 'caroline');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(true);
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec).toBeGreaterThan(0);
		// Ana pauses it: the transport on someone else's song is everyone's.
		await sendPlayerCommand(ana, { cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);

		await ana.goto('/');
		await openSheet(ana);
		const seek = ana.getByRole('dialog', { name: 'Queue' }).getByRole('slider', { name: 'Seek' });
		await expect(seek).toBeVisible();
		// Paused, so only the seek can move the playhead: a whole second at least 2 s away from it.
		const max = Number(await seek.getAttribute('max'));
		const now = (await serverPlayback(world.baseURL)).state.positionSec;
		const target = now >= 3 ? 1 : max - 1;
		expect(Math.abs(target - now), `a seek target away from ${now} s in a ${max} s song`).toBeGreaterThanOrEqual(2);
		await seek.fill(String(target));
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec).toBe(target);

		// The singer's own sheet away from /queue gives its head to their card: no bar there (#2332).
		await theo.goto('/');
		await openSheet(theo);
		await expect(theo.getByRole('dialog', { name: 'Queue' }).getByRole('slider', { name: 'Seek' })).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});
