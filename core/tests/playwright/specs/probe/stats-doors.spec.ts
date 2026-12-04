// #1586: a guest reaches Party stats from Settings with one tap: from You (where the avatar lands) and from The party,
// whose controls are inert for a guest but whose doors are not. Processing stats are the admin's (D-16), so a guest
// gets no door to them. `SHOT_DIR=<dir>` writes You and The party at 390 and 320.
import { test, expect } from '../../world/fixtures';
import type { Page } from '@playwright/test';

const shot = async (page: Page, name: string) => {
	if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
};

test('a guest opens Party stats from You and from The party, and has no door to Processing stats', async ({
	world
}) => {
	const guest = await world.openPhone('Ana');
	for (const from of ['/settings/you', '/settings']) {
		await guest.goto(from);
		const door = guest.getByRole('link', { name: 'Party stats', exact: true });
		await expect(door, `${from}: the Party stats row`).toBeVisible();
		await expect(guest.getByRole('link', { name: 'Processing stats', exact: true }), from).toHaveCount(0);
		// A real tap: Playwright refuses an element inside an `inert` panel.
		await door.click({ timeout: 5_000 });
		await expect(guest).toHaveURL(/\/stats$/);
		await expect(guest.locator('main[aria-label="Party stats"]')).toBeVisible();
	}

	for (const width of [390, 320]) {
		await guest.setViewportSize({ width, height: width === 390 ? 844 : 568 });
		for (const [name, path] of [
			['you', '/settings/you'],
			['party', '/settings']
		] as const) {
			await guest.goto(path);
			await guest.evaluate(() => document.fonts.ready.then(() => true));
			// The doors, at the foot of a settings scope.
			await guest.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
			await shot(guest, `guest-${name}-${width}`);
		}
	}
});
