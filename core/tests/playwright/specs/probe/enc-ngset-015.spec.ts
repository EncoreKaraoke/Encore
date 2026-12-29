// ENC-NGSET-015 (settings.md §1 Wide, AT-SET-34) on a real build: on the canvas Profile is the list and its rows'
// pages (Home shelves, Name and colour, Account, Help and about) open on its right, focus following; Account reads
// Kept on this device; under 64em one pane at a time, with back to the list and Esc; a shelf's options under Home
// shelves are a deeper page with one back row; axe (WCAG 2.2 AA) and no sideways scroll at the wide sizes.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const SPLIT = '[data-region="settings-split"]';
const TITLE = en.nav.profile;
const SHELVES = en.wide.shelves.title;
const ACCOUNT = en.you.account.title;
const HELP = en.you.help.title;
const NAME = en.you.name.title;
const WIDE = { width: 1180, height: 820 };
const TALL = { width: 820, height: 1180 };
const SIZES = [WIDE, { width: 1024, height: 768 }, TALL];

const list = (page: Page) => page.locator(SPLIT).getByRole('navigation', { name: TITLE });
const row = (page: Page, name: string) => list(page).getByRole('link', { name: new RegExp(`^${name}`) });
const right = (page: Page, name: string) => page.locator(SPLIT).getByRole('region', { name });

async function profile(page: Page, size: { width: number; height: number }): Promise<void> {
	await page.setViewportSize(size);
	await page.goto('/profile');
	await expect(page.locator('.enc-canvas')).toBeVisible();
	await expect(row(page, SHELVES)).toBeVisible();
}

test('AT-SET-34 at 1180: Home shelves is first and opens the shelf options on the right; the row lights', async ({
	world
}) => {
	const jo = await world.openPhone('Jo');
	await profile(jo, WIDE);
	await expect(jo.locator(`${SPLIT} .sdet.empty`)).toHaveCount(1);
	const links = list(jo).getByRole('link');
	// The hero, then Home shelves, Account, Help and about (the wide mock's order).
	await expect(links.nth(1)).toHaveText(new RegExp(`^${SHELVES}`));

	await row(jo, SHELVES).click();
	await expect(jo).toHaveURL(/\/profile\/shelves$/);
	await expect(right(jo, SHELVES).locator('[data-screen="home-shelves"]')).toBeVisible();
	await expect(row(jo, SHELVES)).toHaveAttribute('aria-current', 'page');
	await expect(list(jo)).toBeVisible();
	// One head for both panes: the open page draws no second h1.
	await expect(jo.getByRole('heading', { level: 1 })).toHaveCount(1);
	await expect(right(jo, SHELVES).getByRole('switch').first()).toBeFocused();
});

test('AT-SET-34: Account reads Kept on this device, and opens on the right', async ({ world }) => {
	const jo = await world.openPhone('Jo');
	expect((await jo.request.post('/api/me/keep')).ok()).toBe(true);
	await profile(jo, WIDE);
	await expect(row(jo, ACCOUNT)).toContainText('Kept on this device');
	await row(jo, ACCOUNT).click();
	await expect(jo).toHaveURL(/\/you\/account$/);
	const page = right(jo, ACCOUNT);
	await expect(page.locator('[data-region="account-rows"] [data-row="keep"]')).toContainText('Keep me on this device');
	await expect(row(jo, ACCOUNT)).toHaveAttribute('aria-current', 'page');
	await expect(jo.getByRole('heading', { level: 1 })).toHaveCount(1);
	await expect(page.locator(':focus')).toHaveCount(1);

	// Another row swaps the right side; the list stays, and Account's row goes dark.
	await row(jo, HELP).click();
	await expect(jo).toHaveURL(/\/you\/help$/);
	await expect(right(jo, HELP).locator('[data-region="help-sections"]')).toBeVisible();
	await expect(row(jo, ACCOUNT)).not.toHaveAttribute('aria-current', 'page');
});

test('the hero opens Name and colour on the right, lit; Save lands back on Profile', async ({ world }) => {
	const jo = await world.openPhone('Jo');
	await profile(jo, WIDE);
	const hero = list(jo).locator('[data-region="profile-hero"]');
	await hero.click();
	await expect(jo).toHaveURL(/\/you\/name$/);
	const page = right(jo, NAME);
	await expect(page.locator('[data-region="name-field"]')).toBeVisible();
	await expect(hero).toHaveAttribute('aria-current', 'page');
	await expect(page.getByRole('textbox')).toBeFocused();
	await page.getByRole('textbox').fill('Joanne');
	await page.getByRole('button', { name: en.you.name.save }).click();
	await expect(jo).toHaveURL(/\/profile$/);
	await expect(hero).toContainText('Joanne');
});

test('a cold load of a row page opens it beside the list', async ({ world }) => {
	const jo = await world.openPhone('Jo');
	await jo.setViewportSize(WIDE);
	await jo.goto('/you/help');
	await expect(right(jo, HELP).locator('[data-region="help-sections"]')).toBeVisible();
	await expect(row(jo, HELP)).toHaveAttribute('aria-current', 'page');
});

test('You and its other pages keep their own column on the canvas', async ({ world }) => {
	const jo = await world.openPhone('Jo');
	await jo.setViewportSize(WIDE);
	await jo.goto('/you');
	await expect(jo.locator('.enc-canvas')).toBeVisible();
	await expect(jo.locator(SPLIT)).toHaveCount(0);
});

test('a shelf options page under Home shelves is deeper: one back row, back to Home shelves', async ({ world }) => {
	const jo = await world.openPhone('Jo');
	await jo.setViewportSize(WIDE);
	await jo.goto('/profile/shelves/room-loves');
	const back = jo.locator(`${SPLIT} .sdet .dhd`);
	await expect(back).toBeVisible();
	await expect(row(jo, SHELVES)).toHaveAttribute('aria-current', 'page');
	await back.click();
	await expect(jo).toHaveURL(/\/profile\/shelves$/);
	await expect(back).toHaveCount(0);
});

test('Password under Account is deeper too: its fields on the right, one h1, back to Account', async ({ world }) => {
	const jo = await world.openPhone('Jo');
	expect((await jo.request.post('/api/me/keep')).ok()).toBe(true);
	await jo.setViewportSize(WIDE);
	await jo.goto('/you/account/password');
	const pw = right(jo, en.join.login.password);
	await expect(pw.locator('[data-screen="G-32"]')).toBeVisible();
	await expect(row(jo, ACCOUNT)).toHaveAttribute('aria-current', 'page');
	await expect(jo.getByRole('heading', { level: 1 })).toHaveCount(1);
	await jo.locator(`${SPLIT} .sdet .dhd`).click();
	await expect(jo).toHaveURL(/\/you\/account$/);
	await expect(right(jo, ACCOUNT).locator('[data-region="account-rows"]')).toBeVisible();
});

test('at 820 × 1180: one pane at a time, back and Esc return to the list, and focus to its row', async ({ world }) => {
	const jo = await world.openPhone('Jo');
	await profile(jo, TALL);
	await expect(jo.locator(`${SPLIT} .sdet.empty`)).toHaveCount(1);

	await row(jo, SHELVES).click();
	await expect(jo).toHaveURL(/\/profile\/shelves$/);
	await expect(list(jo)).toBeHidden();
	const page = right(jo, SHELVES);
	await expect(page.locator('[data-screen="home-shelves"]')).toBeVisible();
	// The page header takes the name and the back; the list's own head goes.
	await expect(page.getByRole('heading', { level: 2, name: SHELVES })).toBeVisible();
	await expect(jo.getByRole('heading', { level: 1, name: TITLE })).toBeHidden();

	await page.getByRole('button', { name: TITLE }).click();
	await expect(jo).toHaveURL(/\/profile$/);
	await expect(list(jo)).toBeVisible();

	// Across the two layouts (/you/*): Esc back to the list puts focus on the row it left.
	await row(jo, HELP).click();
	await expect(jo).toHaveURL(/\/you\/help$/);
	await expect(list(jo)).toBeHidden();
	await jo.keyboard.press('Escape');
	await expect(jo).toHaveURL(/\/profile$/);
	await expect(row(jo, HELP)).toBeFocused();
});

test('at 1180: Back from a /you page returns focus to its row', async ({ world }) => {
	const jo = await world.openPhone('Jo');
	await profile(jo, WIDE);
	await row(jo, HELP).focus();
	await jo.keyboard.press('Enter');
	await expect(jo).toHaveURL(/\/you\/help$/);
	await expect(right(jo, HELP).locator(':focus')).toHaveCount(1);
	await jo.goBack();
	await expect(jo).toHaveURL(/\/profile$/);
	await expect(row(jo, HELP)).toBeFocused();
});

// The PR's frames: SPLIT_SHOTS=<dir> writes them; any other run skips this.
test('frames: the list, and Home shelves open, at the three wide sizes', async ({ world }) => {
	const dir = process.env.SPLIT_SHOTS;
	test.skip(!dir, 'SPLIT_SHOTS unset');
	const jo = await world.openPhone('Jo');
	for (const size of SIZES) {
		await profile(jo, size);
		await jo.screenshot({ path: `${dir}/profile-${size.width}x${size.height}.png` });
		await row(jo, SHELVES).click();
		await expect(right(jo, SHELVES).locator('[data-screen="home-shelves"]')).toBeVisible();
		await jo.screenshot({ path: `${dir}/profile-shelves-${size.width}x${size.height}.png` });
	}
});

for (const size of SIZES)
	for (const path of ['/profile/shelves', '/you/account'])
		test(`axe and no sideways scroll at ${size.width}, ${path} open`, async ({ world }) => {
			const jo = await world.openPhone('Jo');
			await jo.setViewportSize(size);
			await jo.goto(path);
			await expect(jo.locator(`${SPLIT} .sdet:not(.empty)`)).toBeVisible();
			const wide = await jo.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
			expect(wide).toBeLessThanOrEqual(0);
			const axe = await new AxeBuilder({ page: jo })
				.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
				.include(SPLIT)
				.analyze();
			expect(axe.violations.map((v) => v.id)).toEqual([]);
		});
