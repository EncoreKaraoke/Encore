// D-49 (G-06 §12) on a real build, previewed (DL-BLD-58): the rest of #2281's list.
// - From G-10 the popup opens over the song sheet and closes back to its Add.
// - G-06-AT-15: a search with no banned row is the same with another ban on the list, and opens nothing.
// - quality(page) with the popup open on /search?q=sweet%20caroline and over the crate's sheet, p320/p390 × 100/130 %.
import type { Page } from '@playwright/test';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { DEMO_LIBRARY } from '../../world/seed';
import { formatFailures, quality, setBigText, watchQuality } from '../../../parity/quality';
import { en } from '$lib/copy/en';

/** The built-in ban needs Neil Diamond as the artist, which the `Artist - Title.wav` name gives. */
const BANNED = 'Sweet Caroline';
const SONGS = [BANNED, 'prayer', 'bohemian'];
const SIZES = { p320: { width: 320, height: 640 }, p390: { width: 390, height: 844 } } as const;
const SHOTS = process.env.SHAME_SHOTS;

test.use({
	coreEnv: { ENCORE_PREVIEW_UI: '1' },
	demoLibrary: [
		[...DEMO_LIBRARY, { file: `Neil Diamond - ${BANNED}.wav`, seconds: 8, hz: [246.94, 311.13, 369.99] }],
		{ scope: 'test' }
	]
});

/** A crate holding the banned song and two others, all made, so its rows can be added. */
async function crate(world: World) {
	const worker = await startFakeWorker(world);
	const alex = await world.openPhone('Alex');
	for (const q of SONGS) await readySong(world, alex, q);
	const made = (await alex.request.post('/api/room/crates', { data: { name: 'Belters' } }).then((r) => r.json())) as {
		data: { id: string };
	};
	const tracks = await Promise.all(SONGS.map((q) => world.awaitDemoTrack(q)));
	const put = { op: 'add-many', songIds: tracks.map((t) => t.id) };
	expect((await alex.request.put(`/api/room/crates/${made.data.id}/items`, { data: put })).ok()).toBe(true);
	return { worker, id: made.data.id };
}

/** The crate's banned row opens its sheet, whose Add is refused: the popup over the sheet. Returns the sheet's Add. */
async function popupOverSheet(page: Page, crateId: string) {
	await page.goto(`/crates/${crateId}`);
	const row = page.locator('[data-region="browse-list"] [data-song-card="row"]').filter({ hasText: BANNED });
	await expect(row).toHaveCount(1, { timeout: 15_000 });
	await row.locator('button.open').click();
	const sheet = page.locator('[data-region="song-sheet"]');
	await expect(sheet).toBeVisible();
	const add = sheet.getByRole('button', { name: en.song.addLabel });
	await add.click();
	await expect(page.getByRole('alertdialog')).toBeVisible({ timeout: 10_000 });
	return { sheet, add };
}

test('G-10: a banned Add in the sheet opens the popup over the sheet, and Esc returns to that Add', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, id } = await crate(world);
	try {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize(SIZES.p390);
		const { sheet, add } = await popupOverSheet(sam, id);
		const popup = sam.getByRole('alertdialog');
		await expect(popup).toHaveAccessibleDescription(en.shame.body(BANNED));
		await expect(popup.getByRole('button', { name: en.shame.pick })).toBeFocused();
		await expect(sheet).toBeVisible();
		await expect(sam.locator('[data-sonner-toast]')).toHaveCount(0);
		await sam.keyboard.press('Escape');
		await expect(popup).toHaveCount(0);
		await expect(sheet).toBeVisible();
		await expect(add).toBeFocused();
	} finally {
		await worker.stop();
	}
});

test('G-06-AT-15: a search with no banned row reads the same with another song banned, and opens nothing', async ({
	world
}) => {
	test.setTimeout(120_000);
	await world.awaitDemoTrack('prayer');
	const sam = await world.openPhone('Sam');
	await sam.setViewportSize(SIZES.p390);
	const results = sam.locator('[data-region="search-results"]');
	const read = async () => {
		await sam.goto('/search?q=prayer');
		await expect(results.locator('[data-song-card="row"]').first()).toBeVisible({ timeout: 15_000 });
		// Past the 600 ms settle, so a popup would have opened.
		await sam.waitForTimeout(900);
		await expect(sam.getByRole('alertdialog')).toHaveCount(0);
		return results.ariaSnapshot();
	};
	const before = await read();
	const admin = await world.openPhone('Ruth');
	await world.becomeHost(admin);
	const ban = await admin.request.post('/api/admin/banned-songs', { data: { title: 'Wonderwall', artist: 'Oasis' } });
	expect(ban.ok(), await ban.text()).toBe(true);
	expect(await read()).toBe(before);
});

for (const [size, viewport] of Object.entries(SIZES))
	for (const text of [100, 130] as const) {
		test(`quality(page): the popup on /search?q=sweet%20caroline at ${size}, text ${text} %`, async ({ world }) => {
			test.setTimeout(120_000);
			await world.awaitDemoTrack(BANNED);
			const sam = await world.openPhone('Sam');
			await sam.setViewportSize(viewport);
			await watchQuality(sam);
			await sam.goto('/search?q=sweet%20caroline');
			await expect(sam.getByRole('alertdialog')).toBeVisible({ timeout: 15_000 });
			if (text === 130) await setBigText(sam, true);
			// Past the 360 ms entrance, so the frame shows it held.
			await sam.waitForTimeout(500);
			// The alertdialog focuses its first action, not a title (G-06 §12), so the sheets' focus rule doesn't apply.
			const failures = await quality(sam, { skip: ['focus'] as const });
			expect(failures, formatFailures(failures)).toEqual([]);
			if (SHOTS) await sam.screenshot({ path: join(SHOTS, `search-${size}-t${text}.png`) });
		});

		test(`quality(page): the popup over the crate's sheet at ${size}, text ${text} %`, async ({ world }) => {
			test.setTimeout(180_000);
			const { worker, id } = await crate(world);
			try {
				const sam = await world.openPhone('Sam');
				await sam.setViewportSize(viewport);
				await watchQuality(sam);
				await popupOverSheet(sam, id);
				if (text === 130) await setBigText(sam, true);
				await sam.waitForTimeout(500);
				const failures = await quality(sam, { skip: ['focus'] as const });
				expect(failures, formatFailures(failures)).toEqual([]);
				if (SHOTS) await sam.screenshot({ path: join(SHOTS, `sheet-${size}-t${text}.png`) });
			} finally {
				await worker.stop();
			}
		});
	}
