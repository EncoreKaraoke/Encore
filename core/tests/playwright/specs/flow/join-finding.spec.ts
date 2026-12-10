// G-01 §5 on an ENCORE_FIXTURES=1 build: `/join/[code]` while its preview is on the way. `?state=join-finding` and
// `join-slow` hold the page in Finding the party… and Still looking… (01 §7.1); a cold load's party sign flickers on
// once under the flicker-on exception, never with reduced motion (§9).
// shortcut: a preview that is really slow (the 300 ms and 5 s clocks, and a failed read kept looking) needs a slow
// server the fixture door can't make; those clocks are `FINDING_MS` and `SLOW_MS` in `client/join/name.ts`.
import type { Browser } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

/** A fresh phone, never joined. */
async function phone(world: World, browser: Browser, reducedMotion: 'reduce' | 'no-preference' = 'no-preference') {
	const ctx = await browser.newContext({
		baseURL: world.baseURL,
		viewport: { width: 390, height: 844 },
		reducedMotion
	});
	return ctx.newPage();
}

test('G-01-AT-05: Finding the party… with a spinner and no form; Type the room code goes to /join', async ({
	world,
	browser
}) => {
	const page = await phone(world, browser);
	await page.goto(`/join/${world.code}?state=join-finding`);
	await expect(page.getByRole('heading', { name: 'Finding the party…' })).toBeVisible();
	await expect(page.getByText(`Looking for ${world.code}`, { exact: true })).toBeVisible();
	await expect(page.getByRole('status', { name: 'Finding the party' })).toBeVisible();
	await expect(page.getByLabel('Your name')).toHaveCount(0);
	await page.getByRole('button', { name: 'Type the room code' }).click();
	await expect(page).toHaveURL(/\/join$/);
	await page.context().close();
});

test('G-01-AT-05: Still looking… puts Type the room code first, as the main button, with no line under the title', async ({
	world,
	browser
}) => {
	const page = await phone(world, browser);
	await page.goto(`/join/${world.code}?state=join-slow`);
	await expect(page.getByRole('heading', { name: 'Still looking…' })).toBeVisible();
	await expect(page.getByText('Looking for')).toHaveCount(0);
	// The main button: the primary, at the action size (56), where Finding's quiet one is a 48 tap.
	const box = await page.getByRole('button', { name: 'Type the room code' }).boundingBox();
	expect(box?.height).toBeGreaterThanOrEqual(56);
	await page.context().close();
});

test('G-01 §9: a cold load flickers the party sign on under the flicker-on exception; with reduced motion it is lit at once', async ({
	world,
	browser
}) => {
	for (const motion of ['no-preference', 'reduce'] as const) {
		const page = await phone(world, browser, motion);
		// The fixture room (the fixture door's PINE42, served by `?at=`, as G-01's parity pair): a room with no name
		// draws no sign at all (#4726), and a real room has none yet.
		await page.goto('/join/PINE42?at=arrive');
		const sign = page.locator('[data-screen="G-01"] [data-motion-exception="flicker-on"] h1');
		await expect(sign).toBeVisible();
		const flickering = await sign.evaluate((el) => el.getAnimations().length > 0);
		expect(flickering, motion).toBe(motion === 'no-preference');
		await page.context().close();
	}
});
