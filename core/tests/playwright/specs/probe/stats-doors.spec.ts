// #1586: a guest reaches both stats pages from Settings with one tap: from You (where the avatar lands) and from
// The party, whose controls are inert for a guest but whose doors are not. Processing stats opens as the guest view.
// `SHOT_DIR=<dir>` writes You, The party and Processing stats at 390 and 320.
import { test, expect } from '../../world/fixtures';
import type { Page } from '@playwright/test';

const shot = async (page: Page, name: string) => {
	if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
};

test('a guest opens Party stats and Processing stats from You and from The party', async ({ world }) => {
	const guest = await world.openPhone('Ana');
	for (const from of ['/settings/you', '/settings']) {
		for (const [name, path, title] of [
			['Party stats', '/stats', 'Party stats'],
			['Processing stats', '/metrics', 'Processing stats']
		] as const) {
			await guest.goto(from);
			const door = guest.getByRole('link', { name, exact: true });
			await expect(door, `${from}: the ${name} row`).toBeVisible();
			// A real tap: Playwright refuses an element inside an `inert` panel.
			await door.click({ timeout: 5_000 });
			await expect(guest).toHaveURL(new RegExp(`${path}$`));
			await expect(guest.locator(`main[aria-label="${title}"]`)).toBeVisible();
		}
	}
	// The guest view: no CSV link and no host link out of the page.
	await guest.goto('/metrics');
	await expect(guest.locator('main[aria-label="Processing stats"]')).toBeVisible();
	await expect(guest.getByText('Download these attempts (CSV)')).toHaveCount(0);
	await expect(guest).toHaveURL(/\/metrics$/);

	for (const width of [390, 320]) {
		await guest.setViewportSize({ width, height: width === 390 ? 844 : 568 });
		for (const [name, path] of [
			['you', '/settings/you'],
			['party', '/settings'],
			['metrics', '/metrics']
		] as const) {
			await guest.goto(path);
			await guest.evaluate(() => document.fonts.ready.then(() => true));
			// The doors, at the foot of a settings scope; Processing stats from its top.
			if (name !== 'metrics') await guest.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
			await shot(guest, `guest-${name}-${width}`);
		}
	}
});
