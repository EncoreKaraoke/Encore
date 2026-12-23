// ENC-NGF-004 on the gallery (next-gen shell.md §2, §4, §6; rules.md NG-060 §2). AT-F-06: a ⋯ near the bottom opens
// its menu above it, whole and over the mini-player; one higher up opens below. AT-F-07: Escape or a tap on the scrim
// closes it and focus is back on its ⋯. The destructive confirm is a centred alert with the red action. A screenshot
// of each fails on drift, at 390 and at 360.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';

test.describe.configure({ mode: 'default' });

const PATH = '/components/enc/frame?frame=phone&section=NG-F-popover';
const READY = '[data-part="alert"] button';
// A mini-player stand-in: the shell writes --dock-h on the root, and the dock sits in the bottom that much.
const DOCK = '5.25rem';

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), PATH, READY);
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, width = 390, height = 844): Promise<void> {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width, height });
	await gallery.open(page, PATH, READY);
	await page.addStyleTag({
		content: `:root { --dock-h: ${DOCK}; } [data-test-dock] { position: fixed; inset: auto 0 0; height: ${DOCK}; z-index: 40; pointer-events: none; background: var(--enc-color-surface-bar); }`
	});
	await page.evaluate(() => {
		const dock = document.createElement('div');
		dock.dataset.testDock = '';
		document.body.append(dock);
	});
}

const more = (page: Page, i: number) => page.locator('[data-part="rows"] button.more').nth(i);

/** Puts the ⋯ just above the dock, so a menu below it would reach the mini-player: a screen's height of page goes
 *  above the rows, as on a long page, and the page scrolls the ⋯ down to the dock. */
async function nearBottom(page: Page, i: number): Promise<void> {
	await more(page, i).evaluate((el) => {
		const rows = document.querySelector('[data-part="rows"]')!;
		if (!rows.previousElementSibling?.hasAttribute('data-test-room')) {
			const room = document.createElement('div');
			room.dataset.testRoom = '';
			room.style.height = '100vh';
			rows.before(room);
		}
		const dock = document.querySelector('[data-test-dock]')!.getBoundingClientRect().top;
		scrollBy(0, el.getBoundingClientRect().bottom - dock + 16);
	});
	const box = (await more(page, i).boundingBox())!;
	const dock = (await page.locator('[data-test-dock]').boundingBox())!;
	expect(dock.y - (box.y + box.height)).toBeGreaterThanOrEqual(0);
	expect(dock.y - (box.y + box.height)).toBeLessThan(120);
}

test('AT-F-06: a ⋯ near the bottom opens its menu above it, whole and over the mini-player', async ({ page }) => {
	await open(page);
	await nearBottom(page, 7);
	await more(page, 7).click();
	const menu = page.getByRole('menu');
	await expect(menu).toBeVisible();
	const m = (await menu.boundingBox())!;
	const dot = (await more(page, 7).boundingBox())!;
	const dock = (await page.locator('[data-test-dock]').boundingBox())!;
	expect(m.y + m.height).toBeLessThanOrEqual(dot.y);
	expect(m.y).toBeGreaterThanOrEqual(0);
	expect(m.y + m.height).toBeLessThanOrEqual(dock.y);
	// Its right edge is the ⋯'s.
	expect(m.x + m.width).toBeCloseTo(dot.x + dot.width, 0);
	// Nothing draws over it, the mini-player included (the top layer).
	const top = await page.evaluate(
		([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('[role="menu"]'),
		[m.x + m.width / 2, m.y + m.height / 2]
	);
	expect(top).toBe(true);
});

test('a ⋯ high on the screen opens its menu below it', async ({ page }) => {
	await open(page);
	await more(page, 0).click();
	const m = (await page.getByRole('menu').boundingBox())!;
	const dot = (await more(page, 0).boundingBox())!;
	expect(m.y).toBeGreaterThanOrEqual(dot.y + dot.height);
});

test('AT-F-07: Escape or a tap on the scrim closes the menu and focus is back on its ⋯', async ({ page }) => {
	await open(page);
	const menu = page.getByRole('menu');
	await more(page, 1).click();
	await expect(menu).toBeVisible();
	await expect(menu.getByRole('menuitem').first()).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);
	await expect(more(page, 1)).toBeFocused();

	await more(page, 2).click();
	await expect(menu).toBeVisible();
	// The scrim covers the screen: a tap far from the menu lands on it, not on the page under.
	await page.mouse.click(8, 8);
	await expect(menu).toHaveCount(0);
	await expect(more(page, 2)).toBeFocused();

	// An item runs, then the menu closes the same way.
	await more(page, 3).click();
	await menu.getByRole('menuitem').nth(2).click();
	await expect(page.locator('[data-part="rows"]')).toHaveAttribute('data-picked', 'later:Africa');
	await expect(menu).toHaveCount(0);
	await expect(more(page, 3)).toBeFocused();

	// Tab out of the menu closes it too, never leaving it open over the page focus moved to.
	await more(page, 1).click();
	await expect(menu.getByRole('menuitem').first()).toBeFocused();
	await menu.getByRole('menuitem').last().focus();
	await page.keyboard.press('Tab');
	await expect(menu).toHaveCount(0);
});

test('the destructive confirm is a centred alert with the red action', async ({ page }) => {
	await open(page);
	await page.locator('[data-part="alert"] button').click();
	const alert = page.getByRole('alertdialog');
	await expect(alert).toBeVisible();
	const a = (await alert.boundingBox())!;
	const view = page.viewportSize()!;
	expect(a.x + a.width / 2).toBeCloseTo(view.width / 2, 0);
	expect(Math.abs(a.y + a.height / 2 - view.height / 2)).toBeLessThan(2);
	await expect(alert.locator('[data-confirm]')).toHaveAttribute('data-enc-variant', 'danger');
	// The prototype's alert: no ✕ (Cancel is the way out) and no hairline above the actions.
	await expect(alert.locator('.x')).toHaveCount(0);
	expect(await alert.locator('.foot').evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('0px');
	await alert.locator('[data-confirm]').click();
	await expect(alert).toHaveCount(0);
	await expect(page.locator('[data-part="alert"]')).toHaveAttribute('data-left', '1');
});

for (const [w, h] of [
	[390, 844],
	[360, 780]
] as const) {
	test(`the menu above, the menu below and the alert match their shots at ${w} px`, async ({ page }) => {
		await open(page, w, h);
		await more(page, 0).click();
		await expect(page).toHaveScreenshot(`ng-popover-below-${w}.png`, { animations: 'disabled' });
		await page.keyboard.press('Escape');
		await nearBottom(page, 7);
		await more(page, 7).click();
		await expect(page).toHaveScreenshot(`ng-popover-above-${w}.png`, { animations: 'disabled' });
		await page.keyboard.press('Escape');
		await page.locator('[data-part="alert"] button').click();
		await expect(page.getByRole('alertdialog')).toBeVisible();
		await expect(page).toHaveScreenshot(`ng-popover-alert-${w}.png`, { animations: 'disabled' });
	});
}
