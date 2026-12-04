// ENC-NOW-118 (G-18; C-NOW-01 to C-NOW-05, C-DRW-01, AR-25, AR-33): the Now bar's pill wired to the store, on a real
// build, previewed (DL-BLD-58), in a real room: Zed's turn first, then Ana's.
// shortcut: no fixtures run in this build, so the §5 rows that need `?at=` or `?state=` (AT-05's parity pairs,
// AT-06's full table, AT-13, AT-14, AT-17) are unit-tested on the pure parts (nowbar-from-party.test.ts) and land as
// probes with the fixture-backed screens. The drawer's song card and playback row are H-05's (AT-08, and #1916).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';

const BAR = '[data-region="nowbar"]';
const handle = (page: Page) => page.locator(BAR).getByRole('button', { name: /^Pull up/ });
const body = (page: Page) => page.locator(`${BAR} .open`);

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('G-18-AT-03, AT-06 (live), AT-07: the pill reads your place; tap opens the line at /line; Back, Forward; ↑ and Escape', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { page, worker } = await withTurn(world, 'Ana');
		// The room's TV is on, so line 2 is your place, not "The TV is reconnecting" (which outranks it).
		await world.openTv();
		await page.setViewportSize({ width: 390, height: 760 });
		await page.goto('/playlists');
		// Ana waits behind Zed: her place is the server's (D-25).
		await expect(page.locator(BAR)).toContainText(/You're (2nd|next)/);
		await expect(body(page)).toHaveAccessibleName(/Open the line$/);
		await body(page).click();
		await expect(page).toHaveURL(/\/line$/);
		await expect(page.getByRole('dialog')).toBeVisible();
		// The drawer covers the bar on a phone (G-19 §5) and the nav stays lit on the page beneath.
		await expect(page.locator('nav[aria-label="Main"] [aria-current="page"]')).toHaveText('Playlists');
		await page.goBack();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await page.goForward();
		await expect(page).toHaveURL(/\/line$/);
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.goBack();
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// AT-07: ↑ on the handle opens at the line, focus on its heading; Escape puts focus back on the handle.
		await handle(page).focus();
		await page.keyboard.press('ArrowUp');
		await expect(page).toHaveURL(/\/line$/);
		await expect(page.locator('#ds-line')).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(handle(page)).toBeFocused();
		await worker.stop();
	});

	test('D-06: one tap on Clap sends exactly one react op for the song on stage', async ({ world }) => {
		test.setTimeout(120_000);
		const { worker } = await withTurn(world, 'Gil');
		await world.openTv();
		// Fay has no turn: browsing while Zed sings, so the pill offers Clap (not Get ready).
		const page = await world.openPhone('Fay');
		const sent: { op?: { op?: string; kind?: string; turnId?: string } }[] = [];
		page.on('websocket', (ws) => {
			if (!ws.url().includes('role=phone')) return;
			ws.on('framesent', (f) => {
				try {
					const m = JSON.parse(String(f.payload)) as { t?: string; op?: { op?: string } };
					if (m.t === 'cmd') sent.push(m);
				} catch {
					// not JSON
				}
			});
		});
		await page.goto('/search');
		const clap = page.locator(BAR).getByRole('button', { name: /^Clap for Zed/ });
		await expect(clap).toBeVisible({ timeout: 15_000 });
		await clap.click();
		await expect.poll(() => sent.filter((m) => m.op?.op === 'react').length).toBe(1);
		// Nothing else follows it.
		await page.waitForTimeout(500);
		const reacts = sent.filter((m) => m.op?.op === 'react');
		expect(reacts).toHaveLength(1);
		expect(reacts[0]!.op).toMatchObject({ op: 'react', kind: 'clap' });
		expect(reacts[0]!.op!.turnId).toBeTruthy();
		await worker.stop();
	});

	test('G-18-AT-12 (offline): Reconnecting… with your place, Clap gone; Connected for 2 s on return', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { page, worker } = await withTurn(world, 'Bo');
		await world.openTv();
		await page.goto('/search');
		await expect(page.locator(BAR)).toContainText(/You're/);
		await page.waitForLoadState('networkidle');
		await page.context().setOffline(true);
		await expect(page.locator(BAR)).toContainText(/Reconnecting… · you're still (2nd|1st)/, { timeout: 6_000 });
		await expect(page.locator(BAR).getByRole('button', { name: /^Clap/ })).toHaveCount(0);
		await page.context().setOffline(false);
		await expect(page.locator(BAR)).toContainText('Connected ·', { timeout: 10_000 });
		await expect(page.locator(BAR)).not.toContainText('Connected', { timeout: 4_000 });
		await worker.stop();
	});

	test('G-18-AT-09, AT-10, AT-11: the keyboard hides the bar; drawer motion ≤ 400 ms, none under reduced motion', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		await page.setViewportSize({ width: 390, height: 760 });
		await page.goto('/search');
		await expect(handle(page)).toBeVisible();
		const dock = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dock-h'));
		const docked = await dock();
		expect(parseFloat(docked)).toBeGreaterThan(0);
		await page.getByRole('searchbox').focus();
		await expect(page.locator(BAR)).toBeHidden();
		expect(await dock()).toBe('0rem');
		await page.getByRole('searchbox').blur();
		await expect(handle(page)).toBeVisible();
		await expect.poll(dock).toBe(docked);

		/** Every finite animation running right after `act`, as duration + delay in ms. */
		const motion = async (act: () => Promise<void>) => {
			await act();
			return page.evaluate(() =>
				document
					.getAnimations()
					.map((a) => a.effect?.getTiming())
					.filter((x) => x && x.iterations !== Infinity)
					.map((x) => Number(x!.duration) + Number(x!.delay ?? 0))
			);
		};
		const open = await motion(() => body(page).click());
		await expect(page.getByRole('dialog')).toBeVisible();
		const close = await motion(() => page.keyboard.press('Escape'));
		await expect(page.getByRole('dialog')).toHaveCount(0);
		for (const ms of [...open, ...close]) expect(ms).toBeLessThanOrEqual(400);

		await page.emulateMedia({ reducedMotion: 'reduce' });
		const still = [...(await motion(() => body(page).click())), ...(await motion(() => page.keyboard.press('Escape')))];
		expect(still.filter((ms) => ms > 1)).toEqual([]);
	});

	// The PR's frames: BAR_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the pill in the line, the drawer open, and offline, at 390 and 320', async ({ world }) => {
		const dir = process.env.BAR_SHOTS;
		test.skip(!dir, 'BAR_SHOTS not set');
		test.setTimeout(120_000);
		const { page, worker } = await withTurn(world, 'Dee');
		await world.openTv();
		for (const width of [390, 320]) {
			await page.setViewportSize({ width, height: 640 });
			await page.goto('/search');
			await expect(page.locator(BAR)).toContainText(/You're/);
			await page.waitForLoadState('networkidle');
			await page.screenshot({ path: `${dir}/in-line-${width}.png` });
			await body(page).click();
			await expect(page.getByRole('dialog')).toBeVisible();
			await page.waitForTimeout(500);
			await page.screenshot({ path: `${dir}/drawer-${width}.png` });
			await page.keyboard.press('Escape');
			await expect(page.getByRole('dialog')).toHaveCount(0);
			// Escape put focus back on the handle; the frame is of the pill, not its focus ring.
			await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
			await page.context().setOffline(true);
			await expect(page.locator(BAR)).toContainText('Reconnecting…', { timeout: 6_000 });
			await page.screenshot({ path: `${dir}/offline-${width}.png` });
			await page.context().setOffline(false);
			await expect(page.locator(BAR)).not.toContainText('Reconnecting', { timeout: 10_000 });
		}
		await worker.stop();
	});
});
