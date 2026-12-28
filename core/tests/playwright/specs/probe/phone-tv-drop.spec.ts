// #4648: the room's TV drops as a turn starts. The song still plays (#4597), and the singer's screen says what the Now
// bar says, "TV reconnecting".
import { en } from '$lib/copy/en';
import { test, expect } from '../../world/fixtures';
import { NOW_SINGING, openLyrics, openNowFromBanner, queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { DEMO_LIBRARY } from '../../world/seed';

// 30 s songs: the way to the lyrics is Now, then Back and the bar's row (#6264), so an 8 s one ends on the way.
const SECS = 30;
test.use({
	coreEnv: { ENCORE_FIXTURES: '1' },
	demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }]
});

test('#4648: with the TV gone, Singing reads TV reconnecting', async ({ world }) => {
	test.setTimeout(120_000);
	await startFakeWorker(world, { seconds: SECS });
	const tv = await world.openTv();
	const phone = await world.openPhone('Bart');
	await readySong(world, phone, 'caroline');
	await phone.goto('/search?q=caroline');
	await queueReady(phone, 'caroline');
	await openNowFromBanner(phone, { timeout: 30_000 });
	// Closed as the turn starts, so the song is still playing once the seat reads `reconnecting` (5 s).
	await tv.context().close();
	// The lyrics are the Singing sheet's while Now has none (#6264).
	await expect(phone.locator(NOW_SINGING)).toBeVisible({ timeout: 15_000 });
	await openLyrics(phone);
	const singing = phone.locator('[data-turn-screen="singing"]');
	const card = singing.locator('[data-region="turn-lyrics"]');
	await expect(card.getByText(en.nowbar.tvReconnecting, { exact: true })).toBeVisible({ timeout: 15_000 });
	// Announced too: the screen's status node, mounted all along, now holds the words.
	await expect(singing.getByRole('status').filter({ hasText: en.nowbar.tvReconnecting })).toHaveCount(1);
});
