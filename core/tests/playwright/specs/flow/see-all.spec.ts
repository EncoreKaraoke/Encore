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
