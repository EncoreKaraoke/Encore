// THE MORE SHEET (#1467): from the Cheer tray's More key, every reaction in one grid. A tap reaches the TV as the
// kind it names and the TV draws its picture; the sheet stays for another tap; ✕ and Esc close it with focus back
// on the Cheer key; and More and every sheet key clear the tap floor at 390 and 320.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { stage } from '../../world/reactions';
import { REACTIONS } from '$lib/contract';
import { TAP } from '../gate/measured-design-register';
import type { Locator } from '@playwright/test';

const MORE = '.cheers .more';
const SHEET = 'dialog.sheet';

const sideOf = (key: Locator) =>
	key.evaluate((e) => Math.min((e as HTMLElement).offsetWidth, (e as HTMLElement).offsetHeight));

test('More opens every reaction; a tap reaches the TV and draws there; ✕ and Esc hand focus back', async ({
	world
}) => {
	const { worker, fans, tv, frames } = await stage(world, 1);
	try {
		const fan = fans[0]!;
		await fan.locator(SEL.npCheerKey).click();
		await expect(fan.locator(SEL.npCheer), 'the tray keeps its four').toHaveCount(4);
		for (const width of [390, 320]) {
			await fan.setViewportSize({ width, height: 844 });
			expect(await sideOf(fan.locator(MORE)), `${width}px: More under the tap floor`).toBeGreaterThanOrEqual(TAP);
		}

		await fan.locator(MORE).click();
		const sheet = fan.locator(SHEET);
		await expect(sheet).toBeVisible();
		await expect(fan.locator('.cheers'), 'the sheet takes the tray’s place').toHaveCount(0);
		const names = await sheet.locator('.cheer').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
		expect(names).toEqual(REACTIONS.map((r) => r.label));
		// Every picture drew: the tray's four bundled ones and Again!, which loads on first use.
		await expect.poll(() => sheet.locator('.cheer img').count(), { timeout: 10_000 }).toBe(REACTIONS.length);
		for (const width of [390, 320]) {
			await fan.setViewportSize({ width, height: 844 });
			for (const key of await sheet.locator('button').all())
				expect(await sideOf(key), `${width}px: a sheet key under the tap floor`).toBeGreaterThanOrEqual(TAP);
		}

		// A sheet-only kind reaches the TV as itself, and the TV draws its picture.
		await sheet.getByRole('button', { name: 'Again!', exact: true }).click();
		await expect.poll(() => frames.tv.some((f) => f.includes('"kind":"again"'))).toBe(true);
		await expect(tv.locator(`${SEL.tvReaction} img`).first()).toHaveAttribute('src', /raise/, { timeout: 10_000 });
		await expect(sheet, 'the sheet stays for another tap').toBeVisible();

		await sheet.getByRole('button', { name: 'Close' }).click();
		await expect(sheet).toHaveCount(0);
		await expect(fan.locator(SEL.npCheerKey)).toBeFocused();
		await fan.locator(SEL.npCheerKey).click();
		await fan.locator(MORE).click();
		await expect(sheet).toBeVisible();
		await fan.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await expect(fan.locator(SEL.npCheerKey)).toBeFocused();
		expect(frames.fans[0], 'a phone received room:reacted').toEqual([]);
	} finally {
		await worker.stop();
	}
});
