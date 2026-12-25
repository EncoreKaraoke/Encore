// ENC-NGSH-003 (shell.md §2 and §4, rules.md NG-037 rule 3): your turn starting shows the You're up banner over the
// tab you're on, with no move to /turn. It goes within 5 s, and its tap opens /turn's You're up (until Now has the turn
// states, #5906). AT-SH-05's "another song plays" half and AT-SH-06 wait on the server telling a turn before the song
// in front of it ends (#6237).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong, UP_BANNER } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { SEL } from '../../world/selectors';
import { en } from '$lib/copy/en';

/** Sam alone on Search at `w` px, then an Add that starts Sam's song at once (an empty room). */
async function samUp(world: World, w: number): Promise<Page> {
	const sam = await world.openPhone('Sam');
	await sam.emulateMedia({ reducedMotion: 'reduce' });
	await sam.setViewportSize({ width: w, height: 844 });
	await readySong(world, sam, 'believin');
	await sam.goto('/search');
	await sam.locator(SEL.search).fill('believin');
	await sam
		.locator(SEL.songCard, { hasText: /believin/i })
		.first()
		.locator('> button[data-kind="add"]')
		.click();
	await expect(sam.locator(UP_BANNER)).toBeVisible({ timeout: 15_000 });
	return sam;
}

test('AT-SH-05: the banner shows over Search with no move, and is gone within 5 s', async ({ world }) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const sam = await samUp(world, 390);
		const banner = sam.locator(UP_BANNER);
		await expect(sam).toHaveURL((u) => u.pathname === '/search');
		await expect(sam.locator('[role="status"]').filter({ has: banner })).toHaveCount(1);
		await expect(banner).toHaveAccessibleName(`${en.turn.up.label}. ${en.nowbar.openTurn}`);
		await expect(banner.locator('b')).toHaveText(en.turn.up.label);
		await expect(banner.locator('.line')).toContainText(/believin/i);
		await expect(banner).toBeHidden({ timeout: 6_000 });
		await expect(sam).toHaveURL((u) => u.pathname === '/search');
	} finally {
		await worker.stop();
	}
});

test("the banner's tap opens /turn's You're up", async ({ world }) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const sam = await samUp(world, 390);
		await sam.locator(UP_BANNER).click();
		await expect(sam).toHaveURL(/\/turn$/);
		await expect(sam.locator('[data-region="turn"]')).toBeVisible();
		await expect(sam.locator(UP_BANNER)).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});

test('the banner goes once /turn is open by another way (the pill)', async ({ world }) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const sam = await samUp(world, 390);
		await sam.locator('[data-region="nowbar"] .open').click();
		await expect(sam).toHaveURL(/\/turn$/);
		await expect(sam.locator(UP_BANNER)).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});

// Committed baselines, checked against the prototype's `room-up` banner at 390 and 360. The count ticks, so the shot's
// line is the prototype's own.
for (const w of [390, 360])
	test(`the banner at ${w}`, async ({ world }) => {
		test.setTimeout(120_000);
		const worker = await startFakeWorker(world, { seconds: 120 });
		try {
			const sam = await samUp(world, w);
			const banner = sam.locator(UP_BANNER);
			await banner.locator('.line').evaluate((el) => (el.textContent = 'Purple Rain · starts in 8'));
			await expect(banner).toHaveScreenshot(`up-banner-${w}.png`, { animations: 'disabled' });
		} finally {
			await worker.stop();
		}
	});
