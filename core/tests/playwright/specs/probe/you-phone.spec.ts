// ENC-YOU-135 (G-35 Phone settings; 01 §4.5, AR-43, AR-44): /you/phone on a real build, previewed (DL-BLD-58). Every
// row is this phone's own, so none of it needs the room: 320, quality(), Back and Forward with no history from the
// toggles, Reduce motion on the next pages, a phone that can't buzz, the keyboard, and offline.
// shortcut: AT-04's parity pair runs once G-29's switch PR serves /you unpreviewed, as G-29's own (you.spec.ts).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { deviceWords } from '$lib/components/enc/device-words';
import { quality, watchQuality } from '../../../parity/quality';

const p = en.you.phone;
const G35 = '[data-screen="G-35"]';
const sw = (page: Page, label: string) => page.locator(G35).getByRole('switch', { name: label });
const SWITCHES = [p.buzzLabel, p.rmLabel, p.bigLyrLabel];

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`g35-${name}.png`) });

test.describe('previewed', () => {
	test('G-35-AT-01, AT-02: at 320 Buzz and Reduce motion are in view; quality() at four widths', async ({ world }) => {
		const page = await world.openPhone('Sam');
		await watchQuality(page);
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const) {
			await page.setViewportSize({ width, height });
			await page.goto('/you/phone');
			// AT-W-29: This device on the canvas.
			await expect(page.locator(`${G35} h1`)).toHaveText(width >= 600 ? deviceWords(p.title) : p.title);
			if (width === 320) {
				await expect(sw(page, p.buzzLabel)).toBeInViewport({ ratio: 1 });
				await expect(sw(page, p.rmLabel)).toBeInViewport({ ratio: 1 });
				await shot(page, 'p320');
			}
			if (width === 390) await shot(page, 'p390');
			if (width === 1280) await shot(page, 'w1280');
			// Wide, the rail carries the app's name (G-19 AT-09); it is not guest copy.
			const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
			expect(await quality(page, opts), String(width)).toEqual([]);
		}
	});

	test('G-35-AT-03: You → Phone settings → Back → You; Forward → Phone settings; toggles add no history entry', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.goto('/you');
		await page
			.locator('[data-screen="G-29"]')
			.getByRole('link', { name: new RegExp(en.you.phone.title) })
			.click();
		await expect(page).toHaveURL(/\/you\/phone$/);
		await expect(page.locator(`${G35} h1`)).toBeFocused();
		const before = await page.evaluate(() => history.length);
		for (const label of SWITCHES.slice(1)) await sw(page, label).click();
		expect(await page.evaluate(() => history.length)).toBe(before);
		await page.locator(G35).getByRole('button', { name: en.nav.back }).click();
		await expect(page).toHaveURL(/\/you$/);
		await page.goForward();
		await expect(page).toHaveURL(/\/you\/phone$/);
		await expect(page.locator(`${G35} h1`)).toHaveText(p.title);
	});

	test('G-35-AT-06: Reduce motion sets data-motion="reduce"; Discover and the drawer then run no finite animation', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.goto('/you/phone');
		await sw(page, p.rmLabel).click();
		await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
		const running = () =>
			page.evaluate(
				() =>
					document
						.getAnimations()
						.filter(
							(a) =>
								a.playState === 'running' &&
								Number.isFinite(Number(a.effect?.getTiming().iterations)) &&
								Number(a.effect?.getTiming().duration) > 1
						).length
			);
		await page.goto('/');
		await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
		expect(await running()).toBe(0);
		await page.goto('/line');
		await expect(page.locator('[data-region="nowbar"]')).toBeVisible();
		expect(await running()).toBe(0);
	});

	test("G-35-AT-07: a phone that can't buzz: Buzz is disabled, off, and says why", async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.addInitScript(() => {
			delete (Navigator.prototype as { vibrate?: unknown }).vibrate;
		});
		await page.goto('/you/phone');
		const buzz = sw(page, p.buzzLabel);
		await expect(buzz).toBeDisabled();
		await expect(buzz).toHaveAttribute('aria-checked', 'false');
		await expect(buzz).toHaveAccessibleDescription(p.buzzCant);
		await shot(page, 'no-buzz');
	});

	test.describe('on a served fixture room', () => {
		test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });
		test("G-35 §5: `?state=no-buzz` draws a phone that can't buzz (#5369 nit 14)", async ({ world }) => {
			const page = await world.openPhone('Sam');
			const res = await page.goto('/you/phone?at=theo&state=no-buzz');
			expect(res?.status()).toBe(200);
			const buzz = sw(page, p.buzzLabel);
			await expect(buzz).toBeDisabled();
			await expect(buzz).toHaveAccessibleDescription(p.buzzCant);
		});
	});

	test('G-35-AT-08: Back then the three switches in order; Space toggles each; focus stays on each', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.goto('/you/phone');
		// Focus arrives on the heading (§6); Back is the stop before it, then the three switches.
		await expect(page.locator(`${G35} h1`)).toBeFocused();
		await page.keyboard.press('Shift+Tab');
		await expect(page.locator(G35).getByRole('button', { name: en.nav.back })).toBeFocused();
		for (const label of SWITCHES) {
			await page.keyboard.press('Tab');
			const s = sw(page, label);
			await expect(s).toBeFocused();
			const was = await s.getAttribute('aria-checked');
			await page.keyboard.press('Space');
			await expect(s).toHaveAttribute('aria-checked', was === 'true' ? 'false' : 'true');
			// Focus stays on its row.
			await expect(s).toBeFocused();
			const ring = await s.evaluate((el) => getComputedStyle(el).outlineStyle);
			expect(ring, `${label} shows a focus ring`).not.toBe('none');
		}
	});

	test('G-35-AT-09: offline, the banner shows and Reduce motion still toggles and stays', async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.goto('/you/phone');
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="conn-banner"]')).toBeVisible({ timeout: 15_000 });
		await sw(page, p.rmLabel).click();
		await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
		const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('enc-device') ?? '{}').reduceMotion);
		expect(kept).toBe(true);
		await page.context().setOffline(false);
	});
});
