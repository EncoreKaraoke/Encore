// ENC-DISC-107 (G-07; D-10, AR-13, AR-31): See all on a real build, previewed (DL-BLD-58), in a real room with three
// made songs, so `/browse/ready` (Ready tonight) has rows and `/browse/tonight` none yet.
// shortcut: no fixtures run in this build, so the `?at=` / `?state=` cases (AT-04, AT-05 parity pairs, AT-07's
// none-ready, AT-08's skeletons, AT-12 offline) land with the fixture-backed probes, as G-05's do; AT-13's paging and
// AT-06's full-list counts are unit-tested against the server's own pages (see-all.test.ts). Back lands on Discover,
// `/`.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const CHIP = (name: RegExp) => ({ name });

/** Sam joined and three songs made; every shelf request the page sends is recorded. */
async function room(world: World) {
	const worker = await startFakeWorker(world);
	const page = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, page, q);
	const asked: string[] = [];
	page.on('request', (r) => {
		if (r.url().includes('/api/room/shelves/')) asked.push(new URL(r.url()).search);
	});
	await page.setViewportSize({ width: 390, height: 844 });
	return { worker, page, asked };
}
const chips = (page: Page) => page.locator('[data-region="browse-filters"]');

test.describe('previewed', () => {
	test('G-07-AT-06, AT-03, AT-11: the chips count the list, Ready now presses and adds no history, nothing animates', async ({
		world
	}, testInfo) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world);
		try {
			await page.goto('/');
			// In-app, as a See all tap is: a link the app's router takes.
			await page.evaluate(() => {
				const a = Object.assign(document.createElement('a'), { href: '/browse/ready' });
				document.body.append(a);
				a.click();
				a.remove();
			});
			await expect(page.getByRole('heading', { level: 1, name: 'Ready tonight' })).toBeVisible();
			const all = chips(page)
				.getByRole('radio', CHIP(/^All 3$/))
				.or(chips(page).getByRole('button', CHIP(/All 3$/)));
			const ready = chips(page)
				.getByRole('radio', CHIP(/Ready now 3$/))
				.or(chips(page).getByRole('button', CHIP(/Ready now 3$/)));
			await expect(all).toBeVisible();
			await expect(page.locator('[data-song-row]')).toHaveCount(3);
			// AT-RM-04 (ENC-NGRM-002, list-shelf): the kicker and meta over flat rows, each with its ⋯.
			const head = page.locator('[data-region="browse-head"]');
			await expect(head).toContainText('Shelf');
			await expect(head.locator('[data-region="list-meta"]')).toHaveText('3 songs');
			await expect(page.locator('[data-song-row]').getByRole('button', { name: /^More for / })).toHaveCount(3);
			await page.screenshot({ path: testInfo.outputPath('g07-ready-390.png') });

			await ready.click();
			await expect(page).toHaveURL(/\/browse\/ready\?f=ready$/);
			await expect(ready).toHaveAttribute('aria-checked', 'true');
			await expect(page.locator('[data-region="list-meta"]')).toHaveText('3 ready right now');
			await expect(page.locator('[data-region="browse-list"]')).not.toContainText(
				/2 min to get ready|Can't make tonight/
			);
			// AT-11: once loaded, with reduced motion, nothing runs.
			await page.emulateMedia({ reducedMotion: 'reduce' });
			await expect
				.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length))
				.toBe(0);
			// AT-03: the chip replaced the entry, so one Back is Discover. In-app it is named "Back" (G-07, #4990).
			await page.getByRole('button', { name: 'Back', exact: true }).click();
			await expect(page).toHaveURL(/:\d+\/$/);
		} finally {
			await worker.stop();
		}
	});

	test('G-07-AT-14, AT-09, AT-10, AT-01: a foreign `f` is dropped before any request; an unknown shelf is S-03; keys; 320', async ({
		world
	}, testInfo) => {
		test.setTimeout(180_000);
		const { worker, page, asked } = await room(world);
		try {
			await page.goto('/browse/ready?f=duets');
			await expect(page).toHaveURL(/\/browse\/ready$/);
			await expect(page.locator('[data-song-row]')).toHaveCount(3);
			expect(asked.filter((q) => q.includes('duets'))).toEqual([]);
			await expect(chips(page).getByText(/^All 3$/)).toBeVisible();
			await expect(chips(page).getByText(/^Ready now 3$/)).toBeVisible();

			// AT-10: Back → Search → the chip group; arrows move between chips, Space picks, focus stays on the chip.
			await page.getByRole('heading', { level: 1 }).focus();
			await page.keyboard.press('Shift+Tab');
			// Sam's earlier pages are in this tab's history, so Back goes back in the app and is named "Back" (#4990).
			await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
			// The title is the arrival focus target (tabindex -1), not a tab stop.
			await page.keyboard.press('Tab');
			// The page's own Search, not the tab bar's Search tab (ENC-NGSH-001).
			const main = page.locator('[data-region="browse"]');
			await expect(
				main.getByRole('link', { name: 'Search' }).or(main.getByRole('button', { name: 'Search' }))
			).toBeFocused();
			await page.keyboard.press('Tab');
			// #4913: the focused element must be a chip; `<body>`'s text holds every chip's words too.
			const focusedChip = () =>
				page.evaluate(() => {
					const a = document.activeElement;
					return a?.closest('[data-region="browse-filters"]') ? (a.textContent?.trim() ?? '') : `<${a?.tagName}>`;
				});
			expect(await focusedChip()).toMatch(/All 3/);
			await page.keyboard.press('ArrowRight');
			expect(await focusedChip()).toMatch(/Ready now 3/);
			await page.keyboard.press('Space');
			await expect(page).toHaveURL(/\?f=ready$/);
			// After the chip's page has loaded too: the chips stay mounted, so focus stays on the chip.
			await page.waitForLoadState('networkidle');
			expect(await focusedChip()).toMatch(/Ready now 3/);

			// AT-01: at 320, Ready now and the first row's Add are in view without scrolling.
			await page.setViewportSize({ width: 320, height: 568 });
			const inView = async (sel: ReturnType<Page['locator']>) => {
				const b = (await sel.boundingBox())!;
				return b.y >= 0 && b.y + b.height <= 568;
			};
			expect(await inView(chips(page).getByText(/Ready now 3/))).toBe(true);
			expect(await inView(page.locator('[data-song-row]').first().getByRole('button', { name: /^Add / }))).toBe(true);
			await page.screenshot({ path: testInfo.outputPath('g07-ready-320.png') });

			// An empty shelf by link: the empty card with its two ways out.
			await page.setViewportSize({ width: 390, height: 844 });
			await page.goto('/browse/tonight');
			await expect(page.getByText('Nothing here yet')).toBeVisible();
			await expect(page.getByRole('link', { name: 'Search for a song' })).toBeVisible();
			await page.screenshot({ path: testInfo.outputPath('g07-empty-390.png') });

			// AT-09: an unknown shelf is S-03.
			await page.goto('/browse/nope');
			await expect(page.getByText('Nothing here', { exact: true })).toBeVisible();
		} finally {
			await worker.stop();
		}
	});
});

test('unpreviewed, /browse/ready is live since group 3 switched (DL-BLD-58, #2007)', async ({ world }) => {
	const page = await world.openPhone('Sam');
	const res = await page.goto('/browse/ready');
	expect(res?.status()).toBe(200);
});
