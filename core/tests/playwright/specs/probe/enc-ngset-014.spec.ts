// ENC-NGSET-014 (settings.md §1 Wide, NG-072) on a real build: on the canvas Room settings is the list and each
// of its pages opens on its right (focus following); under 64em one pane at a time, with back to the list and Esc (AT-SET-32); hosts
// have no This box row (AT-SET-33's admin row is #6125's); axe (WCAG 2.2 AA) and no sideways scroll at the wide sizes.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const SPLIT = '[data-region="settings-split"]';
const TITLE = en.room.hub.title;
const TURNS = en.room.turns.title;
const TV = en.room.hub.tvSound;
const WIDE = { width: 1180, height: 820 };
const TALL = { width: 820, height: 1180 };

const list = (page: Page) => page.locator(SPLIT).getByRole('navigation', { name: TITLE });
const row = (page: Page, name: string) => list(page).getByRole('link', { name: new RegExp(`^${name}`) });
const right = (page: Page, name: string) => page.locator(SPLIT).getByRole('region', { name });

async function roomSettings(page: Page, size: { width: number; height: number }): Promise<void> {
	await page.setViewportSize(size);
	await page.goto('/room');
	await expect(page.locator('.enc-canvas')).toBeVisible();
	await expect(row(page, TURNS)).toBeVisible();
}

test('AT-SET-32 at 1180: the right is blank, a row opens its page beside the list and lights', async ({ world }) => {
	const maya = await world.openPhone('Maya');
	await roomSettings(maya, WIDE);
	await expect(maya.locator(`${SPLIT} .sdet.empty`)).toHaveCount(1);
	await expect(maya.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();

	await row(maya, TURNS).click();
	await expect(maya).toHaveURL(/\/room\/turns$/);
	await expect(right(maya, TURNS).locator('[data-region="turns"]')).toBeVisible();
	await expect(list(maya)).toBeVisible();
	await expect(row(maya, TURNS)).toHaveAttribute('aria-current', 'page');

	// Another row swaps the right side; the list stays.
	await row(maya, TV).click();
	await expect(maya).toHaveURL(/\/room\/tv$/);
	await expect(right(maya, TV).locator('[data-region="tv-sound"]')).toBeVisible();
	await expect(row(maya, TURNS)).not.toHaveAttribute('aria-current', 'page');
	// One head for both panes: the open page draws no second h1, and the C-24 plate and banner are the page's.
	await expect(maya.getByRole('heading', { level: 1 })).toHaveCount(1);
});

test('AT-SET-32: a cold load of a page opens it beside the list', async ({ world }) => {
	const maya = await world.openPhone('Maya');
	await maya.setViewportSize(WIDE);
	await maya.goto('/room/turns');
	await expect(right(maya, TURNS).locator('[data-region="turns"]')).toBeVisible();
	await expect(row(maya, TURNS)).toHaveAttribute('aria-current', 'page');
});

test('AT-SET-32 at 820 × 1180: one pane at a time, back and Esc return to the list, a resize keeps the page', async ({
	world
}) => {
	const maya = await world.openPhone('Maya');
	await roomSettings(maya, TALL);
	await expect(maya.locator(`${SPLIT} .sdet.empty`)).toHaveCount(1);

	await row(maya, TURNS).click();
	await expect(maya).toHaveURL(/\/room\/turns$/);
	await expect(list(maya)).toBeHidden();
	const page = right(maya, TURNS);
	await expect(page.locator('[data-region="turns"]')).toBeVisible();
	// The page header takes the name and the back; the list's own head goes.
	await expect(page.getByRole('heading', { level: 2, name: TURNS })).toBeVisible();
	await expect(maya.getByRole('heading', { level: 1, name: TITLE })).toBeHidden();

	await page.getByRole('button', { name: TITLE }).click();
	await expect(maya).toHaveURL(/\/room$/);
	await expect(list(maya)).toBeVisible();

	await row(maya, TURNS).click();
	await expect(list(maya)).toBeHidden();
	await maya.keyboard.press('Escape');
	await expect(maya).toHaveURL(/\/room$/);
	await expect(row(maya, TURNS)).toBeVisible();

	// Across 64em the open page stays open: both panes over it, then one again.
	await row(maya, TURNS).click();
	await expect(maya).toHaveURL(/\/room\/turns$/);
	await maya.setViewportSize(WIDE);
	await expect(list(maya)).toBeVisible();
	await expect(right(maya, TURNS).locator('[data-region="turns"]')).toBeVisible();
	await maya.setViewportSize(TALL);
	await expect(list(maya)).toBeHidden();
	await expect(right(maya, TURNS).locator('[data-region="turns"]')).toBeVisible();
});

test('AT-SET-32 at 1180: opening a row moves focus to the right side; Back returns it to the row', async ({
	world
}) => {
	const maya = await world.openPhone('Maya');
	await roomSettings(maya, WIDE);
	await row(maya, TURNS).focus();
	await maya.keyboard.press('Enter');
	await expect(maya).toHaveURL(/\/room\/turns$/);
	await expect(right(maya, TURNS).locator(':focus')).toHaveCount(1);
	await maya.goBack();
	await expect(maya).toHaveURL(/\/room$/);
	await expect(row(maya, TURNS)).toBeFocused();
});

test("the top band's Room (/room/here) keeps its own column, with no list beside it", async ({ world }) => {
	const maya = await world.openPhone('Maya');
	await maya.setViewportSize(WIDE);
	await maya.goto('/room/here');
	await expect(maya.locator('[data-region="room-view"]')).toBeVisible();
	await expect(maya.locator(SPLIT)).toHaveCount(0);
});

test('AT-SET-33: a host has no This box row', async ({ world }) => {
	const maya = await world.openPhone('Maya');
	await roomSettings(maya, WIDE);
	await expect(list(maya).getByRole('link', { name: /^This box/ })).toHaveCount(0);
});

test('AT-SET-33: the admin picks This box from the foot of the list, and it opens on the right', async ({ world }) => {
	const ada = await world.openPhone('Ada');
	await world.becomeHost(ada);
	await roomSettings(ada, WIDE);
	const box = en.room.box.title;
	await row(ada, box).click();
	await expect(ada).toHaveURL(/\/room\/box$/);
	await expect(right(ada, box).locator('[data-region="this-box"]')).toBeVisible();
	await expect(row(ada, box)).toHaveAttribute('aria-current', 'page');
	await expect(list(ada)).toBeVisible();
});

// The PR's frames: SPLIT_SHOTS=<dir> writes them; any other run skips this.
test('frames: the list, and Turns open, at the three wide sizes', async ({ world }) => {
	const dir = process.env.SPLIT_SHOTS;
	test.skip(!dir, 'SPLIT_SHOTS unset');
	const maya = await world.openPhone('Maya');
	for (const size of [WIDE, { width: 1024, height: 768 }, TALL]) {
		await roomSettings(maya, size);
		await maya.screenshot({ path: `${dir}/room-settings-${size.width}x${size.height}.png` });
		await row(maya, TURNS).click();
		await expect(right(maya, TURNS).locator('[data-region="turns"]')).toBeVisible();
		await maya.screenshot({ path: `${dir}/settings-turns-${size.width}x${size.height}.png` });
	}
});

for (const size of [WIDE, { width: 1024, height: 768 }, TALL]) {
	test(`axe and no sideways scroll at ${size.width}, a page open`, async ({ world }) => {
		const maya = await world.openPhone('Maya');
		await maya.setViewportSize(size);
		await maya.goto('/room/turns');
		await expect(right(maya, TURNS).locator('[data-region="turns"]')).toBeVisible();
		const wide = await maya.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		expect(wide).toBeLessThanOrEqual(0);
		const axe = await new AxeBuilder({ page: maya })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
			.include(SPLIT)
			.analyze();
		expect(axe.violations.map((v) => v.id)).toEqual([]);
	});
}
