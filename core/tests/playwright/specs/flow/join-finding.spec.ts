// G-01 §5 on an ENCORE_FIXTURES=1 build: `/join/[code]` while its preview is on the way. `?state=join-finding` and
// `join-slow` hold the page in Finding the party… and Still looking… (01 §7.1); a cold load's party sign flickers on
// once under the flicker-on exception, never with reduced motion (§9).
// shortcut: a preview that is really slow (the 300 ms and 5 s clocks, and a failed read kept looking) needs a slow
// server the fixture door can't make; those clocks are `FINDING_MS` and `SLOW_MS` in `client/join/name.ts`.
import type { Browser } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

/** A fresh phone, never joined. */
async function phone(world: World, browser: Browser, reducedMotion: 'reduce' | 'no-preference' = 'no-preference') {
	const ctx = await browser.newContext({
		baseURL: world.baseURL,
		viewport: { width: 390, height: 844 },
		reducedMotion
	});
	return ctx.newPage();
}

test('G-01-AT-05: Finding the party… with a spinner and no form; Type the room code instead goes to /join', async ({
	world,
	browser
}) => {
	const page = await phone(world, browser);
	await page.goto(`/join/${world.code}?state=join-finding`);
	await expect(page.getByRole('heading', { name: 'Finding the party…' })).toBeVisible();
	await expect(page.getByText(`Looking for ${world.code}. This takes a second or two.`)).toBeVisible();
	await expect(page.getByRole('status', { name: 'Finding the party' })).toBeVisible();
	await expect(page.getByLabel('Your name')).toHaveCount(0);
	await page.getByRole('button', { name: 'Type the room code instead' }).click();
	await expect(page).toHaveURL(/\/join$/);
	await page.context().close();
});

test('G-01-AT-05: Still looking… puts Type the room code instead first, as the main button', async ({
	world,
	browser
}) => {
	const page = await phone(world, browser);
	await page.goto(`/join/${world.code}?state=join-slow`);
	await expect(page.getByRole('heading', { name: 'Still looking…' })).toBeVisible();
	await expect(
		page.getByText('The Wi-Fi may be slow. Encore keeps looking, or type the code from the TV.')
	).toBeVisible();
	// The main button: the primary, at the action size (56), where Finding's quiet one is a 48 tap.
	const box = await page.getByRole('button', { name: 'Type the room code instead' }).boundingBox();
	expect(box?.height).toBeGreaterThanOrEqual(56);
	await page.context().close();
});

test('G-01 §9: a cold load flickers the party sign on under the flicker-on exception; with reduced motion it is lit at once', async ({
	world,
	browser
}) => {
	for (const motion of ['no-preference', 'reduce'] as const) {
		const page = await phone(world, browser, motion);
		await page.goto(`/join/${world.code}`);
		const sign = page.locator('[data-screen="G-01"] [data-motion-exception="flicker-on"] h1');
		// Attached, not visible: this test room has no party name, so the sign has no text to draw.
		await expect(sign).toBeAttached();
		const flickering = await sign.evaluate((el) => el.getAnimations().length > 0);
		expect(flickering, motion).toBe(motion === 'no-preference');
		await page.context().close();
	}
});
