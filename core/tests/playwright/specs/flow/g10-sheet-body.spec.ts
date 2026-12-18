// G-10 at 320 × 568 on an ENCORE_FIXTURES=1 build (#4841): a phone sheet whose body would scroll in under about three
// lines scrolls as one instead, head, body and footer in order; here the body keeps its own scroll.
import { test, expect } from '../../world/flow-room';

const SHEET = '[data-region="song-sheet"]';

test('#4841: G-10 at 320 × 568: the body keeps its own room', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/song/dancing-queen', host: '/search', tv: '/tv' });
	const page = guest.page;
	await page.setViewportSize({ width: 320, height: 568 });
	const body = page.locator(`${SHEET} [data-region="sheet-body"]`);
	await expect(body.getByText(/^Sung \d+× here$/)).toBeVisible();
	await expect(body).not.toHaveAttribute('data-cramped');
});
