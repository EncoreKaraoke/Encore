// ENC-NGSH-003 (shell.md §2 and §4, rules.md NG-037 rules 3 and 6): your turn starting shows the You're up banner over
// the tab you're on, with no move. It goes within 5 s, and its tap, as the mini-player's, opens Now in your turn's state
// (ENC-NGNOW-004, #5906). Told up after the song playing (#6237), it shows in that song's last 30 s, over it.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { NOW_SINGING, openNowFromBanner, queueReady, readySong, startFromNow, UP_BANNER } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { DEMO_LIBRARY } from '../../world/seed';
import { SEL } from '../../world/selectors';
import { en } from '$lib/copy/en';

const TURN = '[data-region="now-turn"]';
const HEAD = '[data-now-turn]';

/** Sam alone on Search at `w` px, then an Add that starts Sam's song at once (an empty room). */
async function samUp(world: World, w: number): Promise<Page> {
	const sam = await world.openPhone('Sam');
	await sam.emulateMedia({ reducedMotion: 'reduce' });
	await sam.setViewportSize({ width: w, height: 844 });
	await readySong(world, sam, 'believin');
	await sam.goto('/search');
	await sam.locator(SEL.search).fill('believin');
	// Search's flat row (ENC-NGSR-002): its Add shows only under the keyboard, so Enter.
	await sam
		.locator(SEL.songRow, { hasText: /believin/i })
		.first()
		.locator('button.sra')
		.press('Enter');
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
		await expect(banner).toHaveAccessibleName(`${en.turn.up.label}. ${en.nowbar.openNow}`);
		await expect(banner.locator('b')).toHaveText(en.turn.up.label);
		await expect(banner.locator('.line')).toContainText(/believin/i);
		await expect(banner).toBeHidden({ timeout: 6_000 });
		await expect(sam).toHaveURL((u) => u.pathname === '/search');
	} finally {
		await worker.stop();
	}
});

test("rules.md NG-037 test 8: the banner's tap opens Now on your You're up, with Start now", async ({ world }) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const sam = await samUp(world, 390);
		await sam.locator(UP_BANNER).click();
		await expect(sam).toHaveURL(/\/now$/);
		await expect(sam.locator(HEAD)).toHaveAttribute('data-now-turn', 'up');
		await expect(sam.locator(TURN).getByRole('button', { name: en.wide.turn.startNow })).toBeVisible();
		await expect(sam.locator(UP_BANNER)).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});

test('test 8: the mini-player opens Now in the same state, and the banner goes', async ({ world }) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const sam = await samUp(world, 390);
		await sam.locator('[data-region="nowbar"] .open').click();
		await expect(sam).toHaveURL(/\/now$/);
		await expect(sam.locator(HEAD)).toHaveAttribute('data-now-turn', 'up');
		await expect(sam.locator(UP_BANNER)).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});

test.describe('up after', () => {
	// 40 s songs, the library's as long as the worker's: Sam's turn is up after Maya's for its last 30 s (UP_AFTER_SEC).
	test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: 40 })), { scope: 'test' }] });
	test("AT-SH-06 (test 7): told up after Maya's song, the banner shows over it, and its tap opens Now on that song", async ({
		world
	}) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world, { seconds: 40 });
		try {
			const maya = await world.openPhone('Maya');
			const sam = await world.openPhone('Sam');
			await sam.emulateMedia({ reducedMotion: 'reduce' });
			await sam.setViewportSize({ width: 390, height: 844 });
			await readySong(world, maya, 'caroline');
			await readySong(world, sam, 'believin');
			await queueReady(maya, 'caroline');
			// Maya starts hers from Now, so it plays rather than waiting out its intro.
			await openNowFromBanner(maya);
			await startFromNow(maya);
			await queueReady(sam, 'believin');
			await sam.goto('/search');
			const banner = sam.locator(UP_BANNER);
			await expect(banner).toBeVisible({ timeout: 60_000 });
			await expect(banner.locator('.line')).toContainText(/believin/i);
			// Playing beats your turn (rule 1): the mini-player keeps Maya's song.
			await expect(sam.locator('[data-region="nowbar"]')).toContainText(/caroline/i);
			await banner.click();
			await expect(sam).toHaveURL(/\/now$/);
			await expect(sam.locator(HEAD)).toHaveAttribute('data-now-turn', 'upafter');
			await expect(sam.locator(`${HEAD} .big`)).toHaveText(en.wide.turn.upAfter);
			await expect(sam.locator('[data-region="song-card"]')).toContainText(/caroline/i);
			await expect(sam.getByRole('button', { name: en.wide.turn.startNow })).toHaveCount(0);
		} finally {
			await worker.stop();
		}
	});
});

test.describe('after your song', () => {
	// 15 s songs: Sam's ends by itself (a song ended early isn't one of tonight's, so it has no Save), and Maya's still
	// plays for the checks.
	test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: 15 })), { scope: 'test' }] });
	test('test 8: after your song, Now reads Nice one, Find a song and Save, then the song that plays now', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world, { seconds: 15 });
		try {
			const maya = await world.openPhone('Maya');
			const sam = await world.openPhone('Sam');
			await sam.emulateMedia({ reducedMotion: 'reduce' });
			await sam.setViewportSize({ width: 390, height: 844 });
			await readySong(world, sam, 'believin');
			await readySong(world, maya, 'caroline');
			await queueReady(sam, 'believin');
			await openNowFromBanner(sam);
			await startFromNow(sam);
			const singing = sam.locator(NOW_SINGING);
			await expect(singing).toBeVisible({ timeout: 15_000 });
			await queueReady(maya, 'caroline');
			await expect(sam.locator(HEAD)).toHaveAttribute('data-now-turn', 'after', { timeout: 30_000 });
			await expect(sam.locator(`${HEAD} .big`)).toHaveText(en.nowbar.niceOne(''));
			await expect(sam.locator(TURN).getByRole('button', { name: en.line.findSong })).toBeVisible();
			await expect(sam.locator(TURN).getByRole('button', { name: en.turn.yours.save })).toBeVisible();
			await expect(sam.locator('[data-region="now-page"] [data-now-card="playing"]')).toContainText(/caroline/i);
		} finally {
			await worker.stop();
		}
	});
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
