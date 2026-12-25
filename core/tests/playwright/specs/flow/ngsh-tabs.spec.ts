// ENC-NGSH-001 on an ENCORE_FIXTURES=1 build: the phone's tabs Room · Search · You (AT-SH-01), and each tab's avatar
// top-right, which pushes Profile with Back while the tab under it stays lit (AT-SH-02).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const NAV = 'nav[aria-label="Main"]';
const TABS = [
	{ name: en.nav.room, path: '/' },
	{ name: en.nav.search, path: '/search' },
	{ name: en.nav.you, path: '/you' }
] as const;
const tab = (page: Page, name: string) => page.locator(NAV).getByRole('link', { name, exact: true });
const avatar = (page: Page) => page.getByRole('link', { name: en.nav.profile, exact: true });

/** A tab page as a phone opens it. Search's field takes focus on arrival (G-06), which hides the bar for the keyboard,
 *  so it lets go first. */
async function open(page: Page, path: string, width = 390) {
	await page.setViewportSize({ width, height: 844 });
	await page.goto(`${path}?at=arrive&state=joined`);
	await expect(avatar(page)).toBeVisible({ timeout: 15_000 });
	if (path === '/search') await page.locator('[data-region="search-bar"] input').blur();
	await expect(page.locator(NAV)).toBeVisible();
}

for (const width of [390, 360])
	test(`AT-SH-01 at ${width}: Room, Search, You with the current one lit, the avatar top-right of the header`, async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		for (const t of TABS) {
			await open(page, t.path, width);
			await expect(page.locator(`${NAV} a`)).toHaveText([en.nav.room, en.nav.search, en.nav.you]);
			await expect(tab(page, t.name)).toHaveAttribute('aria-current', 'page');
			await expect(page.locator(`${NAV} [aria-current]`)).toHaveCount(1);
			// Top-right: its right edge within the page's inset of the screen's, in the first row, a tap in size.
			const a = (await avatar(page).boundingBox())!;
			expect(a.x + a.width, `${t.path}: right`).toBeGreaterThan(width - 24);
			expect(a.x + a.width, `${t.path}: in view`).toBeLessThanOrEqual(width + 0.5);
			expect(a.y, `${t.path}: top`).toBeLessThan(24);
			expect(Math.min(a.width, a.height), `${t.path}: a tap`).toBeGreaterThanOrEqual(44);
			// One heading for the page, at the left of the same row.
			const h1 = page.getByRole('heading', { level: 1 });
			await expect(h1).toHaveCount(1);
			expect((await h1.boundingBox())!.x).toBeLessThan(a.x);
		}
	});

test('AT-SH-02: from each tab the avatar pushes Profile with Back, the tab stays lit; Back returns to it', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	for (const t of TABS) {
		await open(page, t.path);
		await avatar(page).click();
		await expect(page).toHaveURL(/\/profile$/);
		const push = page.locator('[data-region="push-page"]');
		await expect(push.getByRole('heading', { level: 1, name: en.nav.profile })).toBeFocused();
		await expect(push.locator('[data-region="push-head"]').getByRole('button', { name: en.nav.back })).toBeVisible();
		await expect(tab(page, t.name)).toHaveAttribute('aria-current', 'page');
		await expect(page.locator(`${NAV} [aria-current]`)).toHaveCount(1);
		// Profile's own page (ENC-NGSET-011): its hero is the link to Name and colour.
		await expect(push.locator('[data-region="profile-hero"]')).toHaveAttribute('aria-label', en.you.name.edit);
		await push.getByRole('button', { name: en.nav.back }).click();
		await expect(page).toHaveURL(new RegExp(`${t.path === '/' ? ':\\d+/' : t.path}\\?`));
		await expect(tab(page, t.name)).toHaveAttribute('aria-current', 'page');
		await expect(avatar(page)).toBeFocused();
	}
	// A Profile page pushed from Profile keeps the tab too: Room → Profile → Name and colour.
	await open(page, '/');
	await avatar(page).click();
	await page.locator('[data-region="push-page"] a[href="/you/name"]').click();
	await expect(page).toHaveURL(/\/you\/name$/);
	await expect(tab(page, en.nav.room)).toHaveAttribute('aria-current', 'page');
	// Opened cold, Profile is You's.
	await page.goto('/profile?at=arrive&state=joined');
	await expect(page.locator('[data-region="push-page"]')).toBeVisible({ timeout: 15_000 });
	await expect(tab(page, en.nav.you)).toHaveAttribute('aria-current', 'page');
});

test('ENC-NGSH-001: on the canvas the band carries the avatar, so a tab page draws none of its own', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 820, height: 1180 });
	await page.goto('/you?at=arrive&state=joined');
	await expect(page.locator('[data-region="top-band"]')).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('[data-region="tab-head"] a')).toBeHidden();
	await expect(page.getByRole('heading', { level: 1, name: en.nav.you })).toBeVisible();
});

// The PR's frames: NGSH_TABS_SHOTS=<dir> writes them; any other run skips this.
test('frames: each tab and Profile pushed over You, at 390 and 360', async ({ world }) => {
	const dir = process.env.NGSH_TABS_SHOTS;
	test.skip(!dir, 'NGSH_TABS_SHOTS not set');
	const page = await world.openPhone('Sam');
	for (const width of [390, 360]) {
		for (const t of TABS) {
			await open(page, t.path, width);
			await page.screenshot({ path: `${dir}/${t.name.toLowerCase()}-${width}.png` });
		}
		await avatar(page).click();
		await expect(page.locator('[data-region="push-page"] h1')).toBeFocused();
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/profile-${width}.png` });
	}
});
