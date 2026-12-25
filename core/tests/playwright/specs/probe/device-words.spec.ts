// AT-W-29 (wide.md §5): on the canvas no string about the device in your hand says "phone": Profile's row is This
// device (in r6's App group), Account reads Kept on this device and Keep me on this device, and the page is titled
// This device. Under 37.5em the phone shell keeps its words. On a real build, previewed.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const shot = async (page: Page, name: string) => {
	const dir = process.env.PLAYLIST_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
};
const centre = (page: Page, screen: string) => page.locator(`[data-screen="${screen}"]`);

test.describe('previewed', () => {
	test('AT-W-29: at 1180 Profile, Account and This device say "this device", never "phone"', async ({ world }) => {
		const page = await world.openPhone('Jo');
		expect((await page.request.post('/api/me/keep')).ok()).toBe(true);
		await page.setViewportSize({ width: 1180, height: 820 });

		await page.goto('/profile');
		const profile = centre(page, 'G-29');
		await expect(profile.getByRole('heading', { level: 2, name: en.wide.app })).toBeVisible();
		await expect(profile).not.toContainText(/phone/i);
		await shot(page, 'device-profile-1180x820');

		await profile.getByRole('link', { name: /^This device/ }).click();
		await expect(page).toHaveURL(/\/you\/phone$/);
		await expect(page.getByRole('heading', { level: 1, name: 'This device' })).toBeVisible();
		await expect(page).toHaveTitle('This device');
		await expect(centre(page, 'G-35')).not.toContainText(/phone/i);
		await shot(page, 'device-this-device-1180x820');

		await page.goto('/you/account');
		const account = centre(page, 'G-31');
		await expect(account.getByText('Kept on this device')).toBeVisible();
		await expect(account.getByText('Keep me on this device')).toBeVisible();
		await expect(account).not.toContainText(/phone/i);
		await shot(page, 'device-account-1180x820');
	});

	test('AT-W-29: at 390 the phone shell keeps its words', async ({ world }) => {
		const page = await world.openPhone('Jo');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/profile');
		const profile = centre(page, 'G-29');
		await expect(profile.getByRole('heading', { level: 2, name: en.you.home.groupPhone })).toBeVisible();
		await expect(profile.getByRole('link', { name: new RegExp(`^${en.you.phone.title}`) })).toBeVisible();
		await page.goto('/you/phone');
		await expect(page.getByRole('heading', { level: 1, name: en.you.phone.title })).toBeVisible();
	});
});
