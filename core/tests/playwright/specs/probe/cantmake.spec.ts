// S-10 Can't make songs right now (S-10 §10) in a real room, previewed (DL-BLD-58). No worker at first, so the box
// can't make songs: Sam's Add from Search is held, and S-10 lists it. A worker joining is the "made again" moment.
// AT-03's way in, the line's "Held" link, has its own test (#5089); the rest open S-10 with `?state=cantmake`, the
// layout's D-32 state. AT-04's parity pair runs with the parity suite.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';

/** `CANTMAKE_SHOTS=<dir>` writes the PR's frames. */
const SHOTS = process.env.CANTMAKE_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const S10 = '[data-region="cantmake"]';
const s = en.state.cantMake;
const ready = (page: Page) => page.getByRole('button', { name: s.seeReady });
const plate = (page: Page) => page.locator('[data-region="cantmake-plate"] [role="status"]');
const heldRow = (page: Page) => page.locator('[data-region="cantmake-held"] li', { hasText: 'sweet-caroline' });

/** With SHOTS: `name` at 390 and 320, text at 100 % and 130 %, then back to 390 at 100 %. */
async function frames(page: Page, name: string): Promise<void> {
	if (!SHOTS) return;
	for (const [w, h] of [
		[390, 844],
		[320, 640]
	]) {
		await page.setViewportSize({ width: w, height: h });
		for (const text of ['100', '130']) {
			await page.evaluate((v) => document.documentElement.setAttribute('data-text', v), text);
			await page.waitForTimeout(200);
			await page.screenshot({ path: join(SHOTS, `${name}-${w}-t${text}.png`) });
		}
	}
	await page.evaluate(() => document.documentElement.removeAttribute('data-text'));
	await page.setViewportSize({ width: 390, height: 844 });
}

/** Sam joined with no worker, adds sweet-caroline from Search (held: nothing can make it), then opens S-10. */
async function heldRoom(world: World): Promise<Page> {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/search?q=caroline');
	await page.getByRole('button', { name: /^Add sweet-caroline/ }).click({ timeout: 15_000 });
	await page.goto('/?state=cantmake');
	await expect(page.locator(`${S10} h2`)).toBeFocused({ timeout: 15_000 });
	return page;
}

test.describe('previewed', () => {
	test('S-10-AT-10, AT-05, AT-06: the held Add is listed as yours; a worker joining turns it to Being made', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const page = await heldRoom(world);
		await expect(page.locator(`${S10} h2`)).toHaveText(s.title);
		await expect(page.locator('[data-region="cantmake-held"] h3')).toHaveText(s.heldHeading, { timeout: 30_000 });
		// #4653: the title says the box can't make songs, so no plate says it again.
		await expect(plate(page)).toHaveCount(0);
		// With no plate, the hidden status carries the title, so the maker going off again is announced too.
		await expect(page.locator(S10).getByRole('status')).toHaveText(s.title);
		await expect(heldRow(page)).toContainText(s.yours);
		await expect(heldRow(page)).toContainText(s.heldTag);
		// The test box has no admin account, so the note names nobody (§5 "No admin known").
		await expect(page.locator('[data-region="cantmake-note"]')).toHaveText(s.adminToldNone);
		// The Now bar stays, and the page beneath leaves the tab order.
		await expect(page.locator('[data-region="nowbar"]')).toBeVisible();
		await expect(page.locator('.page')).toHaveAttribute('inert', '');
		if (SHOTS) {
			await page.screenshot({ path: join(SHOTS, 'cantmake-off-390.png') });
			await page.setViewportSize({ width: 320, height: 640 });
			await page.screenshot({ path: join(SHOTS, 'cantmake-off-320.png') });
			await page.setViewportSize({ width: 390, height: 844 });
		}

		// AT-06: a worker joins, the warning clears (room.patch), and the page turns to Made again where it is.
		// A slow separation (2 x 10 s, inside the 30 s progress lease): a quick one makes the song and starts Sam's turn,
		// whose You're singing closes S-10 about 0.3 s after Made again shows, under the check.
		const worker = await startFakeWorker(world, { slowMsFor: { stems: 10_000 } });
		await expect(page.locator(`${S10} h2`)).toHaveText(s.onTitle, { timeout: 30_000 });
		await expect(plate(page)).toHaveCount(0);
		// A status region mounted in both states announces the change (rule 8).
		await expect(page.locator(S10).getByRole('status')).toHaveText(s.onTitle);
		await expect(page.locator('[data-region="cantmake-note"]')).toHaveCount(0);
		await expect(page.locator(S10)).toBeVisible();
		if (SHOTS) await page.screenshot({ path: join(SHOTS, 'cantmake-on-390.png') });
		await worker.stop();
	});

	test('S-10-AT-08, AT-07: focus on the title, Tab to the primary, Escape back; See songs that are ready', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const page = await heldRoom(world);
		await page.keyboard.press('Tab');
		await expect(ready(page)).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(page.locator(S10)).toHaveCount(0);
		await expect(page).toHaveURL(/:\d+\/$/);

		await page.goto('/?state=cantmake');
		await expect(page.locator(`${S10} h2`)).toBeFocused({ timeout: 15_000 });
		await ready(page).click();
		await expect(page).toHaveURL(/\/browse\/room\?f=ready$/);
	});

	test('S-10-AT-03, §5 Offline (#5089): your held line opens S-10, Back returns to The line; offline, S-01 is on S-10', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/search?q=caroline');
		await page.getByRole('button', { name: /^Add sweet-caroline/ }).click({ timeout: 15_000 });
		await page.goto('/line');
		// The row is held once the server sees no worker can make it; the line's words may split at the dot.
		const held = page.getByRole('button', { name: /^Held/ }).first();
		await expect(held).toBeVisible({ timeout: 30_000 });
		await frames(page, 'line-held');
		await held.click();
		await expect(page.locator(`${S10} h2`)).toBeFocused({ timeout: 15_000 });
		await expect(heldRow(page)).toContainText(s.heldTag);
		await page.goBack();
		await expect(page.locator(S10)).toHaveCount(0);
		await expect(page).toHaveURL(/\/line$/);
		await held.click();
		await expect(page.locator(S10)).toBeVisible();
		await page.context().setOffline(true);
		await expect(page.locator(S10).getByText(en.nowbar.reconnecting).first()).toBeVisible({ timeout: 15_000 });
		await frames(page, 'cantmake-offline');
		await page.context().setOffline(false);
	});

	test('S-10-AT-01, AT-09: at 320 with 130 % text the primary is in view; reduced motion runs nothing', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const page = await heldRoom(world);
		await page.setViewportSize({ width: 320, height: 640 });
		await page.evaluate(() => document.documentElement.setAttribute('data-text', '130'));
		await expect(ready(page)).toBeInViewport({ ratio: 1 });
		if (SHOTS) await page.screenshot({ path: join(SHOTS, 'cantmake-off-320-t130.png') });
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.waitForTimeout(300);
		const running = await page.evaluate(
			() =>
				document
					.querySelector('[data-region="cantmake"]')
					?.getAnimations({ subtree: true })
					.filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1).length ?? -1
		);
		expect(running).toBe(0);
	});
});
