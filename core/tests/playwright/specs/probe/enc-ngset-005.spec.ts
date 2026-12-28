// ENC-NGSET-005 Screens on a real build (settings.md §1 settings-screens): a row opens in place with Name, Show and
// Forget this screen, and Forget asks in the row (AT-SET-16); the open row and the ask are reached and left by
// keyboard; axe (WCAG 2.2 AA) and no sideways scroll at the phone and wide sizes, with a row open and Forget asking.
// The flows behind each control (rename, layouts, forget and Undo, locked) are room-screens'.
import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const k = en.room.screen;
const PAGE = '[data-screen="C-08"]';
const opened = (p: Page) => p.locator('[data-region="screen-open"]');
const head = (p: Page, name: string) =>
	p.locator(`${PAGE} [data-region="screen-list"]`).getByRole('button', { name: new RegExp(`^${name}`) });

async function openScreen(browser: Browser, world: World, real = false): Promise<void> {
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, baseURL: world.baseURL });
	if (real) await ctx.addCookies([world.tvCookie]);
	await (await ctx.newPage()).goto(`/tv?room=${encodeURIComponent(world.code)}`);
}
async function screens(browser: Browser, world: World): Promise<Page> {
	await openScreen(browser, world, true);
	await openScreen(browser, world);
	const sam = await world.openPhone('Sam');
	await sam.goto('/room/screens');
	await expect(head(sam, 'Screen 2')).toBeVisible({ timeout: 15_000 });
	return sam;
}

test('AT-SET-16: the open row is Name, Show and Forget this screen, in that order; nothing leaves the page', async ({
	browser,
	world
}) => {
	const sam = await screens(browser, world);
	const row = head(sam, 'Screen 2');
	await expect(row).toContainText(k.all);
	await row.click();
	const open = opened(sam);
	const text = (await open.textContent()) ?? '';
	const at = [en.playlist.name.label, k.shows, k.forget].map((w) => text.indexOf(w));
	expect(at.every((i) => i >= 0)).toBe(true);
	expect([...at].sort((a, b) => a - b)).toEqual(at);
	await expect(open.getByRole('group', { name: k.shows }).getByRole('radio')).toHaveText([k.all, k.words, k.board]);
	await expect(open.getByRole('link')).toHaveCount(0);
	await expect(row).toHaveAttribute('aria-controls', (await open.getAttribute('id'))!);

	await open.getByRole('button', { name: k.forget }).click();
	const ask = open.getByRole('group', { name: k.forgetAsk('Screen 2') });
	await expect(ask.getByRole('button')).toHaveText([k.keep, k.forgetAct]);
	await expect(sam.locator('[role="dialog"], [role="alertdialog"]')).toHaveCount(0);
	await expect(sam).toHaveURL(/\/room\/screens$/);
});

test('AT-SET-16 by keyboard: Enter opens the row, Esc leaves the ask with nothing changed, Enter closes the row', async ({
	browser,
	world
}) => {
	const sam = await screens(browser, world);
	const row = head(sam, 'Screen 2');
	await row.focus();
	await sam.keyboard.press('Enter');
	await expect(row).toHaveAttribute('aria-expanded', 'true');
	const forget = opened(sam).getByRole('button', { name: k.forget });
	await forget.focus();
	await sam.keyboard.press('Enter');
	const keep = opened(sam).getByRole('button', { name: k.keep });
	await expect(keep).toBeFocused();
	await sam.keyboard.press('Escape');
	await expect(forget).toBeFocused();
	expect(((await (await sam.request.get('/api/room/screens')).json()).data as unknown[]).length).toBe(2);
	await row.focus();
	await sam.keyboard.press('Enter');
	await expect(row).toHaveAttribute('aria-expanded', 'false');
	await expect(opened(sam)).toHaveCount(0);
});

test('axe finds no WCAG 2.2 AA violation with a row open and Forget asking, and nothing scrolls sideways', async ({
	browser,
	world
}) => {
	const sam = await screens(browser, world);
	await head(sam, 'Screen 2').click();
	const scan = async () =>
		(
			await new AxeBuilder({ page: sam })
				.include(PAGE)
				.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
				.analyze()
		).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`);
	expect(await scan()).toEqual([]);
	await opened(sam).getByRole('button', { name: k.forget }).click();
	expect(await scan()).toEqual([]);
	for (const [width, height] of [
		[320, 568],
		[390, 844],
		[820, 1180],
		[1024, 768],
		[1180, 820]
	] as const) {
		await sam.setViewportSize({ width, height });
		await expect(opened(sam), `${width}`).toBeVisible();
		expect(await sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}`).toBe(true);
	}
});
