// ENC-PROB-211 (S-11; D-18, D-33, QA-14): This party is full, in place at `/join/{code}` on a real build, previewed
// (DL-BLD-58), with the box's cap set to one phone.
// shortcut: no fixtures run in this build, so `?state=join-full`, `?at=arrive`'s copy (AT-05's 20), the parity pair
// (AT-04) and quality at every size (AT-02) land with the fixture-backed probes.
import type { Browser } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';

async function fresh(world: World, browser: Browser) {
	const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await page.setViewportSize({ width: 320, height: 640 });
	return page;
}
const actions = '[data-region="moment-actions"]';

test.describe('previewed, a box that takes one phone', () => {
	test.use({ coreEnv: { ENCORE_MAX_PHONES: '1' } });

	test('S-11-AT-06, AT-07, AT-01, AT-03: a full party says so in place; Try again asks once; a spot opening shows the name form; Back to the start replaces the entry', async ({
		world,
		browser
	}) => {
		const alex = await world.openPhone('Alex');
		const page = await fresh(world, browser);
		// Try again re-runs the page's load, which reads the preview server-side: one data request per tap.
		const previews: string[] = [];
		page.on('request', (r) => {
			if (new URL(r.url()).pathname === `/join/${world.code}/__data.json`) previews.push(r.url());
		});
		await page.goto(`/join/${world.code}`);
		const screen = page.locator('[data-screen="S-11"]');
		await expect(screen.getByRole('heading', { name: 'This party is full' })).toBeVisible();
		// §6: the heading takes focus on arrival (#5080).
		await expect(screen.getByRole('heading', { name: 'This party is full' })).toBeFocused();
		await expect(screen).toContainText("It's full at 1 phone. Try again in a minute.");
		const retry = page.locator(actions).getByRole('button', { name: 'Try again' });
		const start = page.locator(actions).getByRole('button', { name: 'Back to the start' });
		// AT-01: at 320 both actions are in view.
		await expect(retry).toBeInViewport({ ratio: 1 });
		await expect(start).toBeInViewport({ ratio: 1 });

		// Still full: the same screen, no toast.
		const before = previews.length;
		await retry.click();
		await expect(screen).toBeVisible();
		await expect.poll(() => previews.length).toBe(before + 1);
		await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);

		// A spot opens: Try again shows the name form, in place.
		expect((await alex.context().request.post('/api/room/leave', { data: {} })).status()).toBe(200);
		await alex.context().close();
		await expect
			.poll(
				async () => {
					// Only while S-11 still shows: once the form is back there is no Try again to wait for.
					if (await retry.isVisible()) await retry.click();
					return page.locator('[data-screen="G-01"]').count();
				},
				{ timeout: 20_000 }
			)
			.toBe(1);
		await expect(page.getByLabel('Your name')).toBeVisible();
		await page.context().close();
	});

	test('S-11-AT-03, AT-08: Back to the start goes to /join in place of S-11; offline, Try again waits with its reason', async ({
		world,
		browser
	}) => {
		await world.openPhone('Alex');
		const page = await fresh(world, browser);
		await page.goto('/join');
		await page.goto(`/join/${world.code}`);
		await expect(page.locator('[data-screen="S-11"]')).toBeVisible();
		await page.emulateMedia({ reducedMotion: 'reduce' });
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await page.context().setOffline(true);
		const retry = page.locator(actions).getByRole('button', { name: 'Try again' });
		await expect(retry).toBeDisabled({ timeout: 6_000 });
		const reason = await retry.getAttribute('aria-describedby');
		expect(reason).toBeTruthy();
		// S-01 §6 (#4983): the tap's toast is its reason, with no line beside it.
		await expect(page.locator(`[id="${reason}"]`)).toHaveText('Reconnecting… try again in a moment');
		await page.context().setOffline(false);
		await expect(retry).toBeEnabled({ timeout: 15_000 });
		await page.locator(actions).getByRole('button', { name: 'Back to the start' }).click();
		await expect(page).toHaveURL(/\/join$/);
		await page.goBack();
		await expect(page).toHaveURL(/\/join$/);
		await page.context().close();
	});

	test('#5079, #5080: full after the form was sent, Try again stays on S-11, busy, until the join answers', async ({
		world,
		browser
	}) => {
		const page = await fresh(world, browser);
		await page.goto(`/join/${world.code}`);
		await page.getByLabel('Your name').fill('Theo');
		await world.openPhone('Alex');
		await page.getByRole('button', { name: "I'm in" }).click();
		const screen = page.locator('[data-screen="S-11"]');
		const heading = screen.getByRole('heading', { name: 'This party is full' });
		await expect(heading).toBeFocused();
		// Hold the next join, so the in-between is on screen.
		let release = () => {};
		const held = new Promise<void>((r) => (release = r));
		await page.route('**/api/join', async (route) => {
			await held;
			await route.continue();
		});
		const retry = page.locator(actions).getByRole('button', { name: 'Try again' });
		await retry.click();
		await expect(retry).toHaveAttribute('aria-busy', 'true');
		await expect(screen).toBeVisible();
		await expect(page.getByLabel('Your name')).toHaveCount(0);
		release();
		// Still full: S-11 again, and focus never fell to the page.
		await expect(retry).not.toHaveAttribute('aria-busy', 'true');
		await expect(screen).toBeVisible();
		expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
		await page.context().close();
	});

	test('#5089 item 15: full at load (no join sent), Try again is busy until the reload answers', async ({
		world,
		browser
	}) => {
		await world.openPhone('Alex');
		const page = await fresh(world, browser);
		await page.goto(`/join/${world.code}`);
		const screen = page.locator('[data-screen="S-11"]');
		await expect(screen).toBeVisible();
		// The reload held, so its pending state can be read.
		let release = () => {};
		const held = new Promise<void>((r) => (release = r));
		await page.route(`**/join/${world.code}/__data.json*`, async (route) => {
			await held;
			await route.continue();
		});
		const retry = page.locator(actions).getByRole('button', { name: 'Try again' });
		await retry.click();
		await expect(retry).toHaveAttribute('aria-busy', 'true');
		release();
		await expect(retry).not.toHaveAttribute('aria-busy', 'true');
		await expect(screen).toBeVisible();
		await page.context().close();
	});

	// The PR's frames: JOIN_SHOTS=<dir> writes them; any other run skips this.
	test('frames: S-11 at 320 and 390', async ({ world, browser }) => {
		const dir = process.env.JOIN_SHOTS;
		test.skip(!dir, 'JOIN_SHOTS not set');
		await world.openPhone('Alex');
		const page = await fresh(world, browser);
		await page.goto(`/join/${world.code}`);
		await expect(page.locator('[data-screen="S-11"]')).toBeVisible();
		await page.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/full-320.png` });
		await page.setViewportSize({ width: 390, height: 844 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/full-390.png` });
		await page.context().close();
	});
});
