// ENC-HOST-309 (H-09; D-23, D-39, AR-30, AR-34): End the night from the Room sheet on a real build, previewed
// (DL-BLD-58): the confirm, End now with the finale toast and Night saved, and One more song, then end. S-07 and the
// Undo on Night saved are ended.spec.ts's; the locked row is room-hub.spec.ts's (H-09-AT-09).
// shortcut: no fixtures run in this build, so the `?at=` parity (AT-04) lands with the fixture-backed probes.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { stagePaused } from './audio-probe-support';
import { en } from '$lib/copy/en';

const S07 = '[data-screen="S-07"]';
const c = en.confirm.endNight;

/** The Room sheet over the drawer (`/now?room=1`), then its End the night row: the confirm. */
async function openConfirm(page: Page) {
	await page.goto('/now?room=1');
	await page
		.locator('[data-room-sheet]')
		.getByRole('button', { name: new RegExp(`^${en.room.sheet.endNight}`) })
		.click();
	const confirm = page.getByRole('alertdialog', { name: c.title });
	await expect(confirm).toBeVisible();
	return confirm;
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('H-09-AT-05, AT-06, AT-03: nothing waiting, End now: the finale toast, Night saved in place, Party’s over elsewhere', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const sam = await world.openPhone('Sam');
		const bo = await world.openPhone('Bo');
		await bo.goto('/discover');
		const confirm = await openConfirm(sam);
		await expect(confirm).toContainText(c.body(0));
		await expect(confirm.getByRole('button', { name: c.alt })).toHaveCount(0);
		const depth = await sam.evaluate(() => history.length);
		await confirm.getByRole('button', { name: c.yes }).click();
		await expect(sam).toHaveURL(/\/ended$/);
		await expect(sam.locator(`${S07} h1`)).toHaveText(en.state.ended.saved);
		await expect(sam.getByText(en.toast.endNight)).toBeVisible();
		await expect(sam.getByText(en.toast.onTv(en.notice.endNight({ by: 'Sam' })))).toBeVisible();
		expect(await sam.evaluate(() => history.length), 'the drawer’s entry was replaced').toBe(depth);
		await expect(bo).toHaveURL(/\/ended$/);
		await expect(bo.locator(`${S07} h1`)).toHaveText(en.state.ended.title);
	});

	test('H-09-AT-05, AT-08: a song waiting: One more song, then end sends after-next, says so, and the page stays', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const worker = await startFakeWorker(world);
		const sam = await world.openPhone('Sam');
		for (const q of ['caroline', 'prayer']) await readySong(world, sam, q);
		await stagePaused(await world.openPhone('Zed'), 'caroline');
		await queueReady(sam, 'prayer');
		const confirm = await openConfirm(sam);
		await expect(confirm).toContainText(c.body(1));
		const bodies: unknown[] = [];
		sam.on('request', (r) => r.url().endsWith('/api/room/night/end') && bodies.push(r.postDataJSON()));
		await confirm.getByRole('button', { name: c.alt }).click();
		await expect(sam.getByText(en.toast.lastSong)).toBeVisible({ timeout: 10_000 });
		expect(bodies).toEqual([{ when: 'after-next' }]);
		await expect(confirm).toHaveCount(0);
		await expect(sam).toHaveURL(/\/now/);
		await worker.stop();
	});

	// The PR's frames: H09_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the confirm at 390 and 320 with nothing waiting, and Night saved', async ({ world }) => {
		const dir = process.env.H09_SHOTS;
		test.skip(!dir, 'H09_SHOTS not set');
		test.setTimeout(120_000);
		const sam = await world.openPhone('Sam');
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await openConfirm(sam);
			await sam.waitForTimeout(500);
			await sam.screenshot({ path: `${dir}/confirm-${width}.png` });
		}
		await sam.setViewportSize({ width: 390, height: 844 });
		await sam.getByRole('alertdialog', { name: c.title }).getByRole('button', { name: c.yes }).click();
		await expect(sam.locator(`${S07} h1`)).toHaveText(en.state.ended.saved);
		await sam.waitForTimeout(500);
		await sam.screenshot({ path: `${dir}/saved-toast-390.png` });
		await expect(sam.getByText(en.toast.endNight)).toHaveCount(0, { timeout: 10_000 });
		await sam.screenshot({ path: `${dir}/saved-390.png` });
	});
});
