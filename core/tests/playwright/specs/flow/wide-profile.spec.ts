// ENC-NGSET-015 (settings.md §1 Wide, AT-SET-34): wide Profile's two panes match their baselines: the list with the
// right side blank, and Home shelves open, at 1180 × 820, 1024 × 768 and (one pane) 820 × 1180.
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const SPLIT = '[data-region="settings-split"]';

for (const size of [
	{ width: 1180, height: 820 },
	{ width: 1024, height: 768 },
	{ width: 820, height: 1180 }
])
	test(`ENC-NGSET-015: Profile and Home shelves at ${size.width} × ${size.height} match their baselines`, async ({
		world
	}) => {
		const jo = await world.openPhone('Jo');
		await jo.emulateMedia({ reducedMotion: 'reduce' });
		await jo.setViewportSize(size);
		await jo.goto('/profile');
		const split = jo.locator(SPLIT);
		await expect(split.getByRole('link', { name: new RegExp(`^${en.wide.shelves.title}`) })).toBeVisible();
		await jo.evaluate(() => document.fonts.ready.then(() => undefined));
		// The centre column as it is on screen. The version is the build's and the Now bar is its own, so both are
		// masked; the version's text is fixed first, as the mask takes its box (a CI build's is longer). The pointer
		// leaves the rows so no hover is drawn.
		const column = jo.locator('.enc-shell-page');
		const version = split.locator('a[href="/you/help"] .val');
		const fixVersion = () => version.evaluate((el) => void (el.textContent = '0.0.0'));
		const shot = { animations: 'disabled' as const, mask: [version, jo.locator('[data-region="nowbar"]')] };
		await fixVersion();
		await jo.mouse.move(0, 0);
		await expect(column).toHaveScreenshot(`profile-${size.width}.png`, shot);
		await split.getByRole('link', { name: new RegExp(`^${en.wide.shelves.title}`) }).click();
		await expect(split.locator('[data-screen="home-shelves"]')).toBeVisible();
		if (await version.isVisible()) await fixVersion();
		await jo.mouse.move(0, 0);
		await expect(column).toHaveScreenshot(`profile-shelves-${size.width}.png`, shot);
	});

// #6348 (settings.md §1 Wide shots): Room settings' and Profile's panes span the centre column inside its gutter (20 px
// from 64em, 16 px under it), not the centre page's 46rem; the list is 21rem and the open page takes the rest.
for (const [w, h, gutter] of [
	[1180, 820, 20],
	[820, 1180, 16]
] as const)
	test(`#6348: the settings panes take the centre column at ${w} × ${h}`, async ({ world }) => {
		const jo = await world.openPhone('Jo');
		await jo.setViewportSize({ width: w, height: h });
		const box = (sel: string) =>
			jo
				.locator(sel)
				.first()
				.evaluate((el) => el.getBoundingClientRect().toJSON());
		for (const path of ['/room/people', '/profile']) {
			await jo.goto(path);
			await expect(jo.locator(SPLIT)).toBeVisible();
			const col = await box('.enc-shell-page');
			const split = await box(SPLIT);
			expect(Math.round(split.left - col.left)).toBe(gutter);
			expect(Math.round(col.right - split.right)).toBe(gutter);
		}
		if (w < 1024) return;
		await jo.goto('/room/people');
		expect((await box(`${SPLIT} .sdet`)).width).toBeGreaterThan(440);
	});

// #6350 (r6 spot-hostctl): on the canvas each Who can do what row keeps its Anyone | Host bar at the row's end, beside
// its label, in one pane (820) and two (1180).
test('#6350: Who can do what keeps each bar at its row end at 1180 and 820', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/room/host', host: '/room', tv: '/tv' });
	const page = guest.page;
	await room.load('theo', undefined, { host: 'me' });
	const rows = page.locator('[data-region="host-locks"] .setr');
	for (const vp of [
		{ width: 1180, height: 820 },
		{ width: 820, height: 1180 }
	]) {
		await page.setViewportSize(vp);
		await expect(rows.first()).toBeVisible();
		const out = await rows.evaluateAll((els) =>
			els.map((el) => {
				const row = el.getBoundingClientRect();
				const label = el.querySelector('.tx')!.getBoundingClientRect();
				const bar = el.querySelector('[role="group"]')!.getBoundingClientRect();
				return { mid: Math.abs(label.top + label.height / 2 - (bar.top + bar.height / 2)), end: row.right - bar.right };
			})
		);
		expect(out.length).toBe(7);
		for (const r of out) {
			expect(r.mid).toBeLessThan(4);
			expect(r.end).toBeLessThan(24);
		}
	}
});
