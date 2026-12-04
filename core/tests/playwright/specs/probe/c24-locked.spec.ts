// C-24 Locked by the host on a real build, previewed (DL-BLD-58), in a real room: Zed's song on stage, Ana waiting,
// Sam a guest, Alex the host. A locked control keeps its place and opens the one locked sheet (no history entry; Esc
// gives focus back); Ask Alex reaches the host's phone; offline beats locked; the line's locked heading opens the
// sheet too. shortcut: AT-05's lift needs the host's phone quiet past the grace (minutes), AT-02/AT-04 the fixture
// states; the refused-op race (AT-08) is the ops queue's unit test.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';

const BAR = '[data-region="nowbar"]';
const TOAST = '[data-sonner-toast][data-removed="false"]';
const card = (page: Page) => page.locator('[data-region="song-card"]');
const pb = (page: Page, name: string | RegExp) =>
	card(page).getByRole('group', { name: 'Playback' }).getByRole('button', { name });

async function lock(alex: Page, locks: string[]): Promise<void> {
	expect((await alex.request.post('/api/room/host')).status()).toBe(200);
	expect((await alex.request.put('/api/room/host/locks', { data: { locks, all: false } })).ok()).toBe(true);
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('C-24-AT-01, AT-03, AT-07, AT-09, AT-10: locked Skip opens the sheet; Ask Alex; offline beats locked', async ({
		world
	}) => {
		test.setTimeout(150_000);
		const { worker } = await withTurn(world, 'Ana');
		await world.openTv();
		const alex = await world.openPhone('Alex');
		await alex.goto('/discover');
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 320, height: 640 });
		await sam.goto('/discover');
		await sam.locator(`${BAR} .open`).click();
		// Hold the short fixture song on stage before Skip locks.
		await expect(pb(sam, 'Pause')).toBeEnabled({ timeout: 20_000 });
		await pb(sam, 'Pause').click();
		await expect(pb(sam, 'Resume')).toBeVisible();

		await lock(alex, ['skip']);
		const skip = pb(sam, 'Skip: locked by Alex. Ask Alex');
		await expect(skip).toBeVisible({ timeout: 10_000 });
		// AT-01 at p320 t130.
		await sam.evaluate(() => (document.documentElement.style.fontSize = '130%'));
		await expect(skip).toBeInViewport();
		const shots = process.env.C24_SHOTS;
		if (shots) await sam.screenshot({ path: `${shots}/skip-locked-320-t130.png` });

		// AT-03, AT-09: the sheet is an event sheet (no entry); focus lands on its title and Esc hands it back.
		const length = await sam.evaluate(() => history.length);
		await skip.focus();
		await sam.keyboard.press('Enter');
		const sheet = sam.getByRole('dialog', { name: 'Skip is locked' });
		await expect(sheet).toBeVisible();
		await expect(sheet).toContainText('Alex locked it. Your own songs still work.');
		await expect(sheet.getByRole('heading', { name: 'Skip is locked' })).toBeFocused();
		expect(await sam.evaluate(() => history.length)).toBe(length);
		if (shots) {
			await sam.waitForTimeout(400);
			await sam.screenshot({ path: `${shots}/sheet-320-t130.png` });
		}
		await sam.keyboard.press('Escape');
		await expect(sheet).toBeHidden();
		await expect(skip).toBeFocused();

		// AT-07: Ask Alex, from the sheet, says so on both phones.
		await skip.click();
		await sheet.getByRole('button', { name: 'Ask Alex' }).click();
		await expect(sheet).toBeHidden();
		await expect(sam.locator(TOAST)).toContainText('Asked Alex. Their phone shows: Sam asked about skip.');
		await expect(alex.locator(TOAST)).toContainText('Sam asked about skip.');

		// AT-10: offline, Skip waits with the offline line and loses the lock.
		await sam.waitForLoadState('networkidle');
		await sam.context().setOffline(true);
		await expect(pb(sam, /^Skip$/)).toBeDisabled({ timeout: 6_000 });
		await expect(card(sam).locator('.pbb.lk')).toHaveCount(0);
		await sam.context().setOffline(false);
		await expect(skip).toBeVisible({ timeout: 10_000 });
		await worker.stop();
	});

	test('C-24: the line locked: its heading tag opens "The line is locked", and the sheet turns open when it lifts', async ({
		world
	}) => {
		test.setTimeout(150_000);
		const { worker } = await withTurn(world, 'Ana');
		const alex = await world.openPhone('Alex');
		const bo = await world.openPhone('Bo');
		await lock(alex, ['line']);
		// A cold /line opens the drawer at The line.
		await bo.goto('/line');
		const tag = bo.getByRole('button', { name: 'Alex locked the line. Ask Alex' });
		await expect(tag).toBeVisible({ timeout: 10_000 });
		await tag.click();
		const sheet = bo.getByRole('dialog', { name: 'The line is locked' });
		await expect(sheet).toBeVisible();
		const shots = process.env.C24_SHOTS;
		if (shots) {
			await bo.waitForTimeout(400);
			await bo.screenshot({ path: `${shots}/line-locked-390.png` });
		}
		// The host unlocks while it shows: the sheet says so, with OK only.
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: false } })).ok()).toBe(true);
		await expect(bo.getByRole('dialog', { name: 'The line is open' })).toBeVisible({ timeout: 10_000 });
		if (shots) await bo.screenshot({ path: `${shots}/line-open-390.png` });
		await expect(bo.locator('[data-region="locked"]').getByRole('button', { name: 'Ask Alex' })).toHaveCount(0);
		await worker.stop();
	});
});
