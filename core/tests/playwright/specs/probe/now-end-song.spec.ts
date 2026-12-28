// AT-NOW-09 (ENC-NGNOW-004, #5906): while your own song plays, Now's Skip is End song, and it asks first. Cancel keeps
// the song; End my song ends it and the next singer's song comes on.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { serverPlayback } from './audio-probe-support';
import type { World } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const onStage = (world: World) => serverPlayback(world.baseURL).then(({ state }) => state.currentEntryId);

test('AT-NOW-09: your song plays, End song on Now asks; confirming ends it', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		for (const q of ['caroline', 'believin']) await readySong(world, maya, q);
		await world.openTv();
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');
		await expect.poll(() => onStage(world), { timeout: 30_000 }).not.toBeNull();
		const mayas = await onStage(world);

		await maya.goto('/now');
		const card = maya.locator('[data-now-card]');
		await expect(card).toContainText(/caroline/i, { timeout: 15_000 });
		const end = card.getByRole('button', { name: en.room.playback.endSong, exact: true });
		const yes = maya.getByRole('button', { name: en.confirm.endSong.yes, exact: true });

		await end.click();
		await expect(maya.getByText(en.confirm.endSong.title)).toBeVisible();
		await maya.getByRole('button', { name: en.state.cancel, exact: true }).click();
		await expect(yes).toHaveCount(0);
		expect(await onStage(world)).toBe(mayas);

		await end.click();
		await yes.click();
		await expect.poll(() => onStage(world), { timeout: 10_000 }).not.toBe(mayas);
	} finally {
		await worker.stop();
	}
});
