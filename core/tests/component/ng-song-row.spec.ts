// ENC-NGF-005 on the gallery (rules.md NG-059 § Swipe to add, NG-060; search.md §6). AT-F-08: a swipe right past 40 %
// adds, and the row then shows In the line and stops swiping. AT-F-09: a shorter one snaps back and adds nothing; a tap
// opens the song, a drag never does. AT-F-10: banned, in the line or offline, a row doesn't move. AT-F-11: the
// screen readers' Add adds in place. The first row peeks 56 px once, never under reduced motion. A shot per part.
import { test, expect, type Locator, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';

test.describe.configure({ mode: 'default' });

const PATH = '/components/enc/frame?frame=phone&section=NG-F-row';
const READY = '[data-part="offline"] [data-song-row]:last-child';
const SIZES = [
	[390, 844],
	[360, 780]
] as const;

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), PATH, READY);
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, width = 390, height = 844, still = true): Promise<void> {
	await page.emulateMedia({ reducedMotion: still ? 'reduce' : 'no-preference' });
	await page.setViewportSize({ width, height });
	await gallery.open(page, PATH, READY);
}

const list = (page: Page) => page.locator('[data-part="list"]');
const row = (page: Page, id: string) => page.locator(`[data-part="list"] [data-song-row="${id}"]`);
/** How far right the row's content is drawn, in px. */
const shift = (r: Locator) =>
	r.locator('.slide').evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);

/** A mouse drag right across `share` of the row from its title, held down until `release` runs. */
async function drag(page: Page, r: Locator, share: number): Promise<() => Promise<void>> {
	const box = (await r.boundingBox())!;
	const y = box.y + box.height / 2;
	const x = box.x + box.width * 0.3;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + box.width * share, y, { steps: 10 });
	return () => page.mouse.up();
}

test('AT-F-08: a swipe right past 40 % adds the song; the row shows In the line and no longer swipes', async ({
	page
}) => {
	await open(page);
	const r = row(page, 's2');
	const release = await drag(page, r, 0.5);
	// Mid-swipe the row follows the pointer and the cyan Add shows under it.
	expect(await shift(r)).toBeGreaterThan(150);
	await expect(r.locator('.reveal')).toHaveText('Add');
	await release();
	await expect(list(page)).toHaveAttribute('data-added', 's2');
	await expect(r).toHaveAttribute('data-status', 'inline');
	await expect(r.locator('.tag')).toHaveText('In the line');
	await expect(r.getByRole('button', { name: 'Add to the line' })).toHaveCount(0);
	await expect.poll(() => shift(r)).toBe(0);
	// The drag opened nothing, and the row is still now.
	await expect(list(page)).toHaveAttribute('data-opened', '');
	const again = await drag(page, r, 0.5);
	expect(await shift(r)).toBe(0);
	await again();
	await expect(list(page)).toHaveAttribute('data-added', 's2');
});

test('AT-F-09: a shorter swipe snaps back and adds nothing; a tap opens the song, a drag never does', async ({
	page
}) => {
	await open(page);
	const r = row(page, 's3');
	const release = await drag(page, r, 0.3);
	expect(await shift(r)).toBeGreaterThan(80);
	await release();
	await expect.poll(() => shift(r)).toBe(0);
	await expect(list(page)).toHaveAttribute('data-added', '');
	await expect(list(page)).toHaveAttribute('data-opened', '');
	await r.getByText('Mamma Mia').click();
	await expect(list(page)).toHaveAttribute('data-opened', 's3');
	// The ⋯ is the song menu's own button, 44 px, and opens no song.
	const more = row(page, 's4').getByRole('button', { name: 'Song menu' });
	await more.click();
	await expect(list(page)).toHaveAttribute('data-more', 's4');
	await expect(list(page)).toHaveAttribute('data-opened', 's3');
	const box = (await more.boundingBox())!;
	expect([Math.round(box.width), Math.round(box.height)]).toEqual([44, 44]);
});

test('AT-F-10: a banned row and every row offline do not move, and show no Add', async ({ page }) => {
	await open(page);
	const banned = row(page, 's5');
	await expect(banned.locator('.tag')).toHaveText('banned here');
	await expect(banned.getByRole('button', { name: 'Add to the line' })).toHaveCount(0);
	let release = await drag(page, banned, 0.5);
	expect(await shift(banned)).toBe(0);
	await release();
	const offline = page.locator('[data-part="offline"] [data-song-row]').first();
	await expect(offline).toHaveAttribute('data-status', 'offline');
	await expect(page.locator('[data-part="offline"]').getByRole('button', { name: 'Add to the line' })).toHaveCount(0);
	release = await drag(page, offline, 0.5);
	expect(await shift(offline)).toBe(0);
	await release();
	await expect(list(page)).toHaveAttribute('data-added', '');
});

test('AT-F-11: the Add to the line button adds in place and keeps focus on the song', async ({ page }) => {
	await open(page);
	const r = row(page, 's1');
	const add = r.getByRole('button', { name: 'Add to the line' });
	await add.focus();
	// Hidden until focused, then it shows over the row.
	const box = (await add.boundingBox())!;
	expect(box.width).toBeGreaterThan(100);
	await page.keyboard.press('Enter');
	await expect(list(page)).toHaveAttribute('data-added', 's1');
	await expect(r.locator('.tag')).toHaveText('In the line');
	await expect(r.locator('.open')).toBeFocused();
	await expect(list(page)).toHaveAttribute('data-opened', '');
});

test('the first row peeks 56 px once, then not again on that page', async ({ page }) => {
	await open(page, 390, 844, false);
	const first = row(page, 's1');
	// Sampled over time: out to 56 px within the peek's move, then back to rest.
	const samples: number[] = [];
	const t0 = Date.now();
	while (Date.now() - t0 < 2400) {
		samples.push(Math.round(await shift(first)));
		await page.waitForTimeout(80);
	}
	console.log(`peek samples (px, 80 ms apart): ${samples.join(' ')}`);
	expect(Math.max(...samples)).toBe(56);
	expect(samples.at(-1)).toBe(0);
	expect(await shift(row(page, 's2'))).toBe(0);
	await page.reload();
	await page.locator(READY).waitFor();
	await page.waitForTimeout(1500);
	expect(await shift(row(page, 's1'))).toBe(0);
});

test('under reduced motion the first row does not peek', async ({ page }) => {
	await open(page);
	await page.waitForTimeout(1500);
	expect(await shift(row(page, 's1'))).toBe(0);
});

for (const [w, h] of SIZES) {
	test(`every part matches its shot at ${w} px, mid-swipe included`, async ({ page }) => {
		await open(page, w, h);
		for (const id of ['list', 'offline']) {
			await expect(page.locator(`[data-part="${id}"]`)).toHaveScreenshot(`ng-song-row-${id}-${w}.png`, {
				animations: 'disabled'
			});
		}
		const release = await drag(page, row(page, 's2'), 0.3);
		await expect(row(page, 's2')).toHaveScreenshot(`ng-song-row-swipe-${w}.png`, { animations: 'disabled' });
		await release();
	});
}
