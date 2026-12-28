// ENC-NGSH-004's drift test on an ENCORE_FIXTURES=1 build: the shared states on the new shell against committed
// baselines, at 390 and at 360 (AT-SH-08), and the slim Reconnecting line under the Room tab's header (AT-SH-07; that
// adds are held offline is QA-13's, offline.spec.ts). Each page is also checked for text running past the screen.
// The behaviour paths are shared-states.spec.ts's.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { goOffline } from '../../world/actors';
import { en } from '$lib/copy/en';

const SIZES = [
	[390, 844],
	[360, 780]
] as const;

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });

/** The fixture door's URL for each state, and what shows once it has drawn. */
const STATES: Record<string, { url: string; ready: (page: Page) => Promise<void> }> = {
	error: { url: '/?at=theo&state=error', ready: (page) => expect(heading(page, en.state.error.title)).toBeVisible() },
	notfound: {
		url: '/no-such-page?at=theo',
		ready: (page) => expect(heading(page, en.state.notFound.title)).toBeVisible()
	},
	ended: {
		url: '/ended?at=finale&state=ended',
		ready: (page) => expect(heading(page, en.state.ended.title)).toBeVisible()
	},
	removed: {
		url: '/removed?at=theo&state=removed',
		ready: (page) => expect(heading(page, en.state.removed.title)).toBeVisible()
	},
	waking: {
		url: '/?at=doors&state=waking',
		ready: (page) => expect(heading(page, en.state.waking.title)).toBeVisible()
	},
	cantmake: {
		url: '/?at=theo&maker=off&state=cantmake',
		ready: (page) => expect(page.locator('[data-region="cantmake-lead"]')).toHaveText(en.state.cantMake.body)
	},
	'room-loading': {
		url: '/?at=arrive&state=joined,ideas-error',
		ready: (page) => expect(page.getByRole('status').filter({ hasText: en.discover.error })).toBeVisible()
	}
};

async function noSideways(page: Page): Promise<void> {
	const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
	expect(fits, 'nothing runs past the screen').toBe(true);
}

for (const [w, h] of SIZES) {
	test(`AT-SH-08: each shared state at ${w} px matches its baseline with no clipped text`, async ({
		world,
		browser
	}) => {
		const sam = await world.openPhone('Sam');
		// S-08 is a phone no longer in the room: a fresh one, as a removed phone has no session; Sam's goes to Room.
		const out = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		for (const [name, state] of Object.entries(STATES))
			await test.step(name, async () => {
				const page = name === 'removed' ? out : sam;
				await page.emulateMedia({ reducedMotion: 'reduce' });
				await page.setViewportSize({ width: w, height: h });
				await page.goto(state.url);
				await state.ready(page);
				await noSideways(page);
				await expect(page).toHaveScreenshot(`${name}-${w}.png`, { animations: 'disabled' });
			});
	});

	test(`AT-SH-07: offline, one slim Reconnecting line shows under the Room tab's header at ${w} px`, async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.setViewportSize({ width: w, height: h });
		await page.goto('/?at=theo');
		// ENC-NGRM-001 (#6254): the Room tab's header is hero B's; the line floats just under the hero.
		const title = page.locator('[data-region="room-hero"] h1');
		await expect(title).toBeVisible({ timeout: 15_000 });
		await goOffline(page);
		const line = page.locator('[data-region="discover-float"] [data-region="conn-banner"]');
		await expect(line).toContainText(en.state.conn.chip, { timeout: 8_000 });
		expect((await line.boundingBox())!.y).toBeGreaterThanOrEqual((await title.boundingBox())!.y);
		await expect(page.locator('[data-region="conn-banner"]')).toHaveCount(1);
		// One line: no icon, the words on one row beside Try again.
		await expect(line.locator('svg')).toHaveCount(0);
		const words = line.locator('p');
		const height = (await words.boundingBox())!.height;
		const lineHeight = await words.evaluate((p) => parseFloat(getComputedStyle(p).lineHeight));
		expect(height).toBeLessThanOrEqual(lineHeight + 1);
		await noSideways(page);
		await expect(page).toHaveScreenshot(`room-offline-${w}.png`, { animations: 'disabled' });
		await page.context().setOffline(false);
	});
}
