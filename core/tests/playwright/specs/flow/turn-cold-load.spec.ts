// #5137 (G-22 / G-24 §5 loading) on an ENCORE_FIXTURES=1 build: Sam's phone on `/turn` at `theo` (3rd, so the guard
// keeps the page), reloaded with its socket held, so no snapshot ever lands. The page shows S-04's skeleton after
// 300 ms, and never the stand-in's "You're next" with its End song button, which would leave the turn for /you.
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

test('#5137: before the first snapshot /turn shows the S-04 skeleton, not the stand-in', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	const page = guest.page;
	await expect(page.locator('[data-turn-screen="waiting"]')).toBeVisible();
	// Accepted and never answered: no hello reaches the room, so no snapshot comes back.
	await page.routeWebSocket(/\/ws\?role=phone/, () => {});
	await page.reload();
	await expect(page.locator('[data-loading-screen="turn"] [data-skeleton="rows"]')).toBeVisible();
	await expect(page.getByRole('heading', { name: en.nowbar.youreNext })).toHaveCount(0);
	await expect(page.getByRole('button', { name: en.room.playback.endSong })).toHaveCount(0);
	await expect(page.locator('[data-stand-in="turn"]')).toHaveCount(0);
});
