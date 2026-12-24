// G-06-AT-16, AT-18, AT-19 (D-49, G-06 §12): a search settled on a banned top row, on a real build, previewed
// (DL-BLD-58). Nothing opens while typing; 600 ms after the last key (or at once on Enter) the popup opens once for the
// query; Esc leaves focus in the field and the banned row gone; settling back on the query reopens it; Pick something
// else empties the field. #3583: a pause on a partial query ("sweet carol") opens nothing, and an Add of the banned row
// always opens it. SHAME_SHOTS=<dir> keeps the phone frames.
import { join } from 'node:path';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { en } from '$lib/copy/en';

/** The built-in ban needs Neil Diamond as the artist, which the `Artist - Title.wav` name gives. */
const BANNED = 'Sweet Caroline';
const SHOTS = process.env.SHAME_SHOTS;

test.use({
	demoLibrary: [
		[...DEMO_LIBRARY, { file: `Neil Diamond - ${BANNED}.wav`, seconds: 8, hz: [246.94, 311.13, 369.99] }],
		{ scope: 'test' }
	]
});

test('G-06-AT-16, AT-18, AT-19: a settled banned search opens the popup once; the row leaves; Pick empties q', async ({
	world
}) => {
	test.setTimeout(120_000);
	await world.awaitDemoTrack(BANNED);
	const sam = await world.openPhone('Sam');
	await sam.setViewportSize({ width: 390, height: 844 });
	await sam.goto('/search');
	const field = sam.getByRole('searchbox', { name: en.search.placeholder });
	const popup = sam.getByRole('alertdialog');
	const rows = sam.locator('[data-region="search-results"] [data-song-row]');

	// AT-16: nothing while typing, nor 150 ms after the last key when the results come; then the popup.
	await field.pressSequentially('sweet caroline', { delay: 40 });
	await sam.waitForTimeout(250);
	await expect(popup).toHaveCount(0);
	await expect(popup).toBeVisible({ timeout: 10_000 });
	await expect(popup).toHaveAccessibleName(en.shame.builtin.headline);
	await expect(popup).toHaveAccessibleDescription(en.shame.body(BANNED));
	await expect(popup.getByRole('button', { name: en.shame.pick })).toBeFocused();

	// AT-19: Esc closes with focus in the field and the banned row gone from the results.
	await sam.keyboard.press('Escape');
	await expect(popup).toHaveCount(0);
	await expect(field).toBeFocused();
	await expect(rows.filter({ hasText: BANNED })).toHaveCount(0);
	// AT-18: the same q doesn't reopen it.
	await sam.waitForTimeout(800);
	await expect(popup).toHaveCount(0);

	// AT-18: another query, settled, then back: it opens again, at once on Enter.
	await field.fill('prayer');
	await field.press('Enter');
	await expect(rows.first()).toBeVisible({ timeout: 10_000 });
	await expect(popup).toHaveCount(0);
	await field.fill('sweet caroline');
	await field.press('Enter');
	await expect(popup).toBeVisible({ timeout: 5_000 });

	// AT-19: Pick something else closes it, empties q and focuses the field.
	await popup.getByRole('button', { name: en.shame.pick }).click();
	await expect(popup).toHaveCount(0);
	await expect(field).toHaveValue('');
	await expect(field).toBeFocused();
	await expect(sam).not.toHaveURL(/[?&]q=/);
});

test('#3583: a pause on a partial query opens nothing; its Add of the banned row always does', async ({ world }) => {
	test.setTimeout(120_000);
	await world.awaitDemoTrack(BANNED);
	const sam = await world.openPhone('Sam');
	await sam.setViewportSize({ width: 390, height: 844 });
	await sam.goto('/search');
	const field = sam.getByRole('searchbox', { name: en.search.placeholder });
	const popup = sam.getByRole('alertdialog');
	const row = sam.locator('[data-region="search-results"] [data-song-row]').filter({ hasText: BANNED });
	const sheet = sam.locator('[data-region="song-sheet"]');
	const shot = async (name: string) => {
		if (!SHOTS) return;
		// Past the popup's 360 ms entrance, so the frame shows it held.
		await sam.waitForTimeout(500);
		await sam.screenshot({ path: join(SHOTS, `${name}.png`) });
	};

	// Typing stops on each partial query for well past the 600 ms settle: the row is there, the popup never comes.
	for (const part of ['sweet', ' carol']) {
		await field.pressSequentially(part, { delay: 40 });
		await expect(row).toHaveCount(1, { timeout: 10_000 });
		await sam.waitForTimeout(1_500);
		await expect(popup).toHaveCount(0);
	}
	await shot('partial-sweet-carol-settled');

	// ENC-NGSR-002, AT-SR-04: its row says it's banned and has no Add. AT-SR-06: an Add from its page is refused
	// song_banned: the popup, every time.
	await expect(row).toHaveAttribute('data-status', 'banned');
	await expect(row.getByRole('button', { name: /^Add / })).toHaveCount(0);
	// The sheet stays open under the popup, so its Add is pressed again from there.
	await row.locator('button.open').click();
	for (const n of [1, 2]) {
		await sheet.locator('[data-region="sheet-foot"]').getByRole('button', { name: en.song.addLabel }).click();
		await expect(popup).toBeVisible({ timeout: 10_000 });
		await expect(popup).toHaveAccessibleName(en.shame.builtin.headline);
		await expect(popup.getByRole('button', { name: en.shame.pick })).toBeVisible();
		if (n === 1) await shot('partial-add-popup');
		await sam.keyboard.press('Escape');
		await expect(popup).toHaveCount(0);
	}
	await sam.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);

	// The last keys name the whole title: nothing mid-typing, then the popup once it settles.
	await field.focus();
	await field.press('End');
	await field.pressSequentially('ine', { delay: 40 });
	await sam.waitForTimeout(250);
	await expect(popup).toHaveCount(0);
	await expect(popup).toBeVisible({ timeout: 10_000 });
	await shot('whole-title-settled');
});
