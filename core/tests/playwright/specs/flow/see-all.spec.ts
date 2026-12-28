// G-07 The room loves (See all) on an ENCORE_FIXTURES=1 build: at `theo` Sam's Valerie is in their songs, so its flat
// row shows In the line in place of its Add.
import { test, expect } from '../../world/flow-room';

// #4449: the row once ran 13 px past a 320 phone's edge, and the page scrolled sideways.
for (const width of [390, 320])
	test(`G-07 #4449: at ${width} the page is the screen's width and the Added row is whole inside it`, async ({
		room
	}) => {
		const { guest } = await room.open('theo', { guest: '/browse/room', host: '/search', tv: '/tv' });
		const page = guest.page;
		await page.setViewportSize({ width, height: width === 390 ? 844 : 640 });
		// The phone's flat row (ENC-NGRM-002): In the line in place of its Add.
		const row = page.locator('[data-region="browse-list"] [data-song-row]').filter({ hasText: 'Valerie' });
		await expect(row).toBeVisible();
		await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
		const box = await row.boundingBox();
		expect(box!.x + box!.width).toBeLessThanOrEqual(width);
		// DL-BLD-79: no title or artist breaks inside a word ("Valeri/e", "Wineh/ouse" once did at 320).
		const broken = await page
			.locator('[data-region="browse-list"] [data-song-row] .tx > span')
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
	// #6009: a request the service worker makes never meets `page.route`, so the hold held only while the worker was
	// not yet in charge. The page comes back with none, so the hold always holds.
	await page.addInitScript(() => {
		navigator.serviceWorker.register = () => new Promise(() => {});
	});
	await page.evaluate(async () => {
		for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
	});
	await page.reload();
	await expect(page.locator('[data-region="browse-list"] [data-song-row]').first()).toBeVisible();
	let release = () => {};
	const held = new Promise<void>((r) => (release = r));
	let asked = false;
	// `goto` moves the URL only once the data has come, so the URL is checked after the release.
	await page.route(/\/browse\/room\/__data\.json\?.*f=ready/, async (r) => {
		asked = true;
		await held;
		await r.continue();
	});
	const ready = chips.getByRole('radio', { name: /Ready now/ }).or(chips.getByRole('button', { name: /Ready now/ }));
	await ready.focus();
	await page.keyboard.press('Space');
	await expect.poll(() => asked, { message: "Ready now's page was asked for" }).toBe(true);
	// The reload is held: the chips and the rows are still drawn, not S-04's Loading.
	await expect(chips).toBeVisible();
	await expect(page.locator('[data-region="browse-list"]')).toBeVisible();
	await expect(ready).toBeFocused();
	release();
	await expect(page).toHaveURL(/[?&]f=ready$/);
	await expect(ready).toBeFocused();
});

// G-07-AT-01 with the room's history head drawn (#4918): at 320 the head, the chips and the first row's Add are all
// in view without scrolling. The #4918 ruling: on a phone the head folds to one tappable line under the chips.
test('G-07-AT-01 #4918: at 320 the room loves head leaves Ready now and the first Add in view', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/browse/room', host: '/search', tv: '/tv' });
	const page = guest.page;
	await page.setViewportSize({ width: 320, height: 568 });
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
