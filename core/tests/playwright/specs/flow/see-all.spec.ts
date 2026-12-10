// G-07 The room loves (See all) on an ENCORE_FIXTURES=1 build: at `theo` Sam's Valerie is in their songs, so its row
// shows the "Added" row in place of the round +.
import { test, expect } from '../../world/flow-room';

// #4449: at 130 % the row once ran its row 13 px past a 320 phone's edge, and the page scrolled sideways.
for (const text of [100, 130] as const)
	for (const width of [390, 320])
		test(`G-07 #4449: at ${width} × ${text} % the page is the screen's width and the Added row is whole inside it`, async ({
			room
		}) => {
			const { guest } = await room.open('theo', { guest: '/browse/room', host: '/search', tv: '/tv' });
			const page = guest.page;
			await page.setViewportSize({ width, height: width === 390 ? 844 : 640 });
			await page.evaluate((big) => {
				if (big) document.documentElement.dataset.text = '130';
				else delete document.documentElement.dataset.text;
			}, text === 130);
			const row = page.locator('[data-region="browse-list"] [data-song-card="row"]').filter({ hasText: 'Valerie' });
			await expect(row).toBeVisible();
			await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
			const box = await row.boundingBox();
			expect(box!.x + box!.width).toBeLessThanOrEqual(width);
			// DL-BLD-79: no title or artist breaks inside a word ("Valeri/e", "Wineh/ouse" once did at 320 × 130 %).
			const broken = await page
				.locator('[data-region="browse-list"] [data-song-card="row"] .tx > :is(b, .ar)')
				.evaluateAll((els) =>
					els.flatMap((el) => {
						const range = document.createRange();
						const out: string[] = [];
						const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
						for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null)
							for (const m of node.data.matchAll(/\S+/g)) {
								range.setStart(node, m.index);
								range.setEnd(node, m.index + m[0].length);
								if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) out.push(m[0]);
							}
						return out;
					})
				);
			expect(broken, 'words broken across lines').toEqual([]);
		});

// #4913 (G-07 §6): a chip filters in place. While the chip's page loads the chips and rows stay up, so focus stays.
test('G-07 #4913: while a chip reloads, the chips stay mounted and the pressed chip keeps focus', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/browse/room', host: '/search', tv: '/tv' });
	const page = guest.page;
	const chips = page.locator('[data-region="browse-filters"]');
	await expect(page.locator('[data-region="browse-list"] [data-song-card="row"]').first()).toBeVisible();
	let release = () => {};
	const held = new Promise<void>((r) => (release = r));
	await page.route(/__data\.json/, async (r) => {
		await held;
		await r.continue();
	});
	const ready = chips.getByRole('radio', { name: /Ready now/ }).or(chips.getByRole('button', { name: /Ready now/ }));
	await ready.focus();
	await page.keyboard.press('Space');
	await expect(page).toHaveURL(/[?&]f=ready$/);
	// The reload is held: the chips and the rows are still drawn, not S-04's Loading.
	await expect(chips).toBeVisible();
	await expect(page.locator('[data-region="browse-list"]')).toBeVisible();
	release();
	await page.waitForLoadState('networkidle');
	await expect(ready).toBeFocused();
});

// G-07-AT-01 with the room's history head drawn (#4918): at 320 × 130 % the head, the chips and the first row's Add
// are all in view without scrolling. The #4918 ruling: on a phone the head folds to one tappable line under the chips.
test('G-07-AT-01 #4918: at 320 × 130 % the room loves head leaves Ready now and the first Add in view', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/browse/room', host: '/search', tv: '/tv' });
	const page = guest.page;
	await page.setViewportSize({ width: 320, height: 568 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	await expect(page.locator('[data-region="room-history"]')).toBeVisible();
	const ready = page.locator('[data-region="browse-filters"]').getByText(/Ready now/);
	// The first row with an Add: at `theo` a row may be Sam's own, showing Added instead.
	const add = page.locator('[data-region="browse-list"]').getByRole('button', { name: /^Add / }).first();
	for (const el of [ready, add]) {
		const b = (await el.boundingBox())!;
		expect(b.y).toBeGreaterThanOrEqual(0);
		expect(b.y + b.height).toBeLessThanOrEqual(568);
	}
	// The fold is one tappable line under the chips: a tap opens the weeks and Top artists.
	const head = page.locator('[data-region="room-history"]');
	const chipsBox = (await page.locator('[data-region="browse-filters"]').boundingBox())!;
	expect((await head.boundingBox())!.y).toBeGreaterThan(chipsBox.y);
	await expect(head.getByText('Top artists')).toBeHidden();
	await head.getByText(/sung here/).click();
	await expect(head.getByText('Top artists')).toBeVisible();
});

test('G-07 #4918: wider than a phone the room loves head is drawn whole above the chips', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/browse/room', host: '/search', tv: '/tv' });
	const page = guest.page;
	await page.setViewportSize({ width: 1280, height: 800 });
	const head = page.locator('[data-region="room-history"]');
	await expect(head.getByText('Top artists')).toBeVisible();
	const chipsBox = (await page.locator('[data-region="browse-filters"]').boundingBox())!;
	expect((await head.boundingBox())!.y).toBeLessThan(chipsBox.y);
});
