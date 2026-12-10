// #4648: the room's TV drops as a turn starts. The song still plays (#4597), and the singer's screen says what the Now
// bar says, "TV reconnecting", never "On the TV now".
import { en } from '$lib/copy/en';
import { test, expect } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

test('#4648: with the TV gone, Singing reads TV reconnecting, not On the TV now', async ({ world }) => {
	test.setTimeout(120_000);
	await startFakeWorker(world);
	const tv = await world.openTv();
	const phone = await world.openPhone('Bart');
	await readySong(world, phone, 'caroline');
	await phone.goto('/search?q=caroline');
	await queueReady(phone, 'caroline');
	await phone.waitForURL(/\/turn/, { timeout: 30_000 });
	// Closed as the turn starts, so the 8 s fixture is still playing once the seat reads `reconnecting` (5 s).
	await tv.context().close();
	const singing = phone.locator('[data-turn-screen="singing"]');
	const card = singing.locator('[data-region="turn-lyrics"]');
	await expect(card.getByText(en.nowbar.tvReconnecting, { exact: true })).toBeVisible({ timeout: 15_000 });
	await expect(singing.getByText(en.turn.singing.onTv, { exact: true })).toHaveCount(0);
	// Announced too: the screen's status node, mounted all along, now holds the words.
	await expect(singing.getByRole('status').filter({ hasText: en.nowbar.tvReconnecting })).toHaveCount(1);
});
