// LESS TEXT ON SONGS (#1468, Library): the empty state, the host's storage bar with its kept segment and Over badge,
// Sort & filter's count badge, and a song sheet with a failed remake and a locked Delete, at 390x844, 320x568 and
// 1280x800 (where the count and Sort & filter share one header row, #1643), plus 320 at 200% text.
// `SHOT_OUT=<dir>` writes the frames there; it runs on main too, for the before frames.
import { test, expect } from '../../world/fixtures';
import type { Page, TestInfo } from '@playwright/test';
import type { LibrarySizes, Media } from '$lib/contract';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SIZES = [
	{ width: 390, height: 844, big: false },
	{ width: 320, height: 568, big: false },
	{ width: 320, height: 568, big: true },
	{ width: 1280, height: 800, big: false }
];
const ARTISTS = ['The Night Shift', 'Marisol Vega', 'Harbor Lights'];
const GB = 1_000_000_000;

const song = (i: number): Media =>
	({
		id: `lt${i}`,
		source: 'youtube',
		sourceRef: `lt-${i}`,
		title: ['Neon Rain', 'Paper Moons', 'Velvet', 'Satellite Heart', 'Summer in Reverse', 'Kitchen Floor'][i % 6],
		artist: ARTISTS[i % ARTISTS.length],
		artistCanonical: ARTISTS[i % ARTISTS.length],
		durationSec: 200,
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		vocalsRef: `derived/stems/lt${i}-vocals.flac`,
		instrumentalRef: `derived/stems/lt${i}-instrumental.flac`
	}) as Media;

const SIZES_BODY: LibrarySizes = {
	songs: Object.fromEntries(
		Array.from({ length: 6 }, (_, i) => [
			`lt${i}`,
			{
				bytes: 3.5 * GB,
				plays: i,
				kept: i === 1,
				remakeFailed: i === 0 ? 'the separator ran out of memory' : undefined,
				lyricsRemakeFailed: i === 0 ? 'no words were heard in the vocals' : undefined
			}
		])
	),
	totalBytes: 21 * GB,
	keptBytes: 7 * GB,
	capBytes: 20 * GB
};

async function serve(page: Page, n: number): Promise<void> {
	await page.unroute('**/api/library');
	await page.route('**/api/library', (r) =>
		r.fulfill({ json: { library: Array.from({ length: n }, (_, i) => song(i)), tags: {}, processing: [] } })
	);
	await page.unroute('**/api/admin/library/sizes');
	await page.route('**/api/admin/library/sizes', (r) => r.fulfill({ json: SIZES_BODY }));
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	const out = process.env.SHOT_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	await page.evaluate(() => document.fonts.ready.then(() => true));
	await page.waitForTimeout(300);
	const path = join(out, `${name}.png`);
	await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
	await testInfo.attach(`${name}.png`, { path, contentType: 'image/png' });
	// Nothing runs past the right edge, at any size or text scale.
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
		`${name}: no sideways scroll`
	).toBe(true);
}

test('Songs with less text: empty, Manage, Sort & filter, and a song sheet', async ({ world }, testInfo) => {
	test.setTimeout(300_000);
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	for (const vp of SIZES) {
		const tag = `${vp.width}${vp.big ? '-200' : ''}`;
		await host.setViewportSize({ width: vp.width, height: vp.height });
		const scale = async () => {
			if (vp.big) await host.evaluate(() => document.documentElement.style.setProperty('font-size', '32px'));
		};

		await serve(host, 0);
		await host.goto('/');
		await expect(host.getByRole('heading', { name: 'No karaoke tracks yet' })).toBeVisible({ timeout: 20_000 });
		await scale();
		await shot(host, testInfo, `empty-${tag}`);

		await serve(host, 6);
		await host.goto('/');
		await expect(host.locator('.shelf .row').first()).toBeVisible({ timeout: 20_000 });
		await scale();
		// Filtered to one artist, the panel shut: the count badge shows a filter is on.
		await host.getByRole('button', { name: /^Sort & filter/ }).click();
		await host
			.locator('#library-refine')
			.getByRole('button', { name: /^Marisol Vega/ })
			.click();
		await host.getByRole('button', { name: /^Sort & filter/ }).click();
		await shot(host, testInfo, `filtered-${tag}`);
		await host.getByRole('button', { name: /^Sort & filter/ }).click();
		await host
			.locator('#library-refine')
			.getByRole('button', { name: /^Marisol Vega/ })
			.click();
		await host.getByRole('button', { name: /^Sort & filter/ }).click();

		await host.getByTestId('manage-toggle').click();
		await expect(host.getByTestId('pick-all')).toBeVisible();
		await shot(host, testInfo, `manage-${tag}`);

		// The song whose remakes failed, its Sound reason opened where the build has one to open.
		await host.locator('[data-testid="manage-row"]', { hasText: 'Neon Rain' }).locator('button.open').click();
		const sheet = host.locator('[data-testid="song-sheet"]');
		await expect(sheet).toBeVisible();
		const reason = sheet.locator('[data-testid="remake-failed"] summary');
		if (await reason.count()) {
			await shot(host, testInfo, `failed-closed-${tag}`);
			await reason.click();
			await expect(sheet.locator('[data-testid="remake-failed"] p')).toBeVisible();
		}
		await shot(host, testInfo, `failed-sheet-${tag}`);

		// The kept song: its Delete locked.
		await host.locator('[data-testid="manage-row"]', { hasText: 'Paper Moons' }).locator('button.open').click();
		await expect(sheet).toContainText('Paper Moons');
		await shot(host, testInfo, `kept-sheet-${tag}`);
		await host.getByTestId('manage-toggle').click();
	}
});
