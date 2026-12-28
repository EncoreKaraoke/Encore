// ENC-NGSET-004 TV and sound on a real build (settings.md §1 settings-tv): one page from Room settings' row, the
// preview, the TV and another phone following each change within a second (AT-SET-14), and the Sound group's Guide
// voice editing in its row (AT-SET-15; Key change and Volume live on the song and Now, #6171); axe (WCAG 2.2 AA) and
// no sideways scroll at the phone and wide sizes.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const PAGE = '[data-region="tv-sound"]';
const k = en.room.tvSound;
const SECOND = { timeout: 1_000 };

const settingsOf = async (page: Page) =>
	(
		(await (await page.request.get('/api/room/settings')).json()) as {
			data: {
				tvBehind: string;
				guideLevelDefault: number;
				tvLyrics: Record<string, unknown>;
				tvOnScreen: Record<string, unknown>;
			};
		}
	).data;
const option = (page: Page, row: string, name: string) =>
	page.locator(PAGE).getByRole('group', { name: row }).getByRole('radio', { name, exact: true });
const toggle = (page: Page, name: string) => page.locator(PAGE).getByRole('switch', { name });
const look = (page: Page, name: string) =>
	page.locator(PAGE).getByRole('group', { name: en.room.behind.title }).getByRole('button', { name });
const preview = (page: Page) => page.locator(`${PAGE} [data-region="tv-preview"] figure`);

async function open(page: Page): Promise<void> {
	await page.goto('/room');
	await page
		.locator('[data-region="room-group"]')
		.getByRole('link', { name: new RegExp(`^${en.room.hub.tvSound}`) })
		.click();
	await expect(page).toHaveURL(/\/room\/tv$/);
	await expect(page.getByRole('heading', { level: 1, name: en.room.hub.tvSound })).toBeVisible();
	await expect(preview(page)).toBeVisible();
}

test('AT-SET-14: one page in the mock’s order, with no TV look sub-pages and no Cheers page', async ({ world }) => {
	const maya = await world.openPhone('Maya');
	await open(maya);
	const page = maya.locator(PAGE);
	// The rows' words in the page's order, after the preview (its pills are lower case or say Next:).
	const text = (await page.locator(':scope > :not([data-region="tv-preview"])').allTextContents()).join(' ');
	const at = [
		k.size.label,
		k.lines,
		k.looks.beat,
		k.upNext,
		k.joinCode,
		en.cheer.pickerTitle,
		k.sound,
		en.turn.sound.guide
	].map((w) => text.indexOf(w));
	expect(
		at.every((n, i) => n >= 0 && (i === 0 || n > at[i - 1]!)),
		`${at}`
	).toBe(true);
	await expect(look(maya, k.looks.beat)).toBeVisible();
	await expect(page.getByRole('link')).toHaveCount(0);
	for (const name of [k.size.big, k.size.bigger, en.room.tvLyrics.size.huge])
		await expect(option(maya, k.size.label, name)).toBeVisible();
	for (const name of ['1', '2', '3']) await expect(option(maya, k.lines, name)).toBeVisible();
	// The frames against the mock's shots (settings-tv.png, -full.png), when asked for.
	const dir = process.env.TV_SHOTS;
	if (dir)
		for (const [width, height] of [
			[390, 844],
			[1180, 820]
		] as const) {
			await maya.setViewportSize({ width, height });
			await maya.evaluate(() => document.fonts.ready);
			await page.screenshot({ path: `${dir}/settings-tv-${width}.png` });
		}
});

test('AT-SET-14: each change shows in the preview at once and on the TV and another phone within a second', async ({
	world
}) => {
	const tv = await world.openTv();
	const maya = await world.openPhone('Maya');
	const jo = await world.openPhone('Jo');
	await open(maya);
	await open(jo);

	await look(maya, k.looks.one).click();
	await expect(look(maya, k.looks.one)).toHaveAttribute('aria-pressed', 'true');
	await expect(preview(maya)).toHaveAttribute('data-behind', 'one');
	await expect(tv.locator('.backdrop')).toHaveAttribute('data-behind', 'one', SECOND);
	await expect(preview(jo)).toHaveAttribute('data-behind', 'one', SECOND);

	await option(maya, k.size.label, en.room.tvLyrics.size.huge).click();
	await expect(preview(maya)).toHaveClass(/sz-huge/);
	await expect(preview(jo)).toHaveClass(/sz-huge/, SECOND);

	await option(maya, k.lines, '1').click();
	await expect(preview(maya).locator('p')).toHaveCount(1);
	await expect(preview(jo).locator('p')).toHaveCount(1, SECOND);

	for (const [name, pill] of [
		[k.upNext, 'next'],
		[k.joinCode, 'qr'],
		[en.cheer.pickerTitle, 'cheers']
	] as const) {
		await expect(preview(maya).locator(`[data-pill="${pill}"]`)).toHaveCount(1);
		await toggle(maya, name).click();
		await expect(toggle(maya, name)).toHaveAttribute('aria-checked', 'false');
		await expect(preview(maya).locator(`[data-pill="${pill}"]`)).toHaveCount(0);
		await expect(preview(jo).locator(`[data-pill="${pill}"]`)).toHaveCount(0, SECOND);
	}
	const s = await settingsOf(maya);
	expect(s.tvBehind).toBe('one');
	expect(s.tvLyrics).toMatchObject({ size: 'huge', lines: '0' });
	expect(s.tvOnScreen).toMatchObject({ next: 'off', qr: 'off', code: false, cheers: false });
});

test('#6172: Picture, Colour and Visualizer, in that order, each reach the TV within a second', async ({ world }) => {
	const tv = await world.openTv();
	const maya = await world.openPhone('Maya');
	await open(maya);
	const group = maya.locator(PAGE).getByRole('group', { name: en.room.behind.title });
	await expect(group.getByRole('button')).toHaveText([k.looks.beat, k.looks.one, en.room.behind.viz]);
	for (const [v, name] of [
		['one', k.looks.one],
		['viz', en.room.behind.viz],
		['beat', k.looks.beat]
	] as const) {
		await look(maya, name).click();
		await expect(tv.locator('.backdrop')).toHaveAttribute('data-behind', v, SECOND);
	}
});

test('AT-SET-15: Guide voice edits in its row (Off / Low / Full)', async ({ world }) => {
	const maya = await world.openPhone('Maya');
	await open(maya);
	const sound = maya.locator(`${PAGE} [data-region="sound"]`);
	await expect(sound.getByRole('heading', { name: k.sound })).toBeVisible();
	for (const [name, level] of [
		[en.turn.guide.off, 0],
		[en.turn.guide.full, 1]
	] as const) {
		const put = maya.waitForRequest((r) => r.url().endsWith('/api/room/settings') && r.method() === 'PUT');
		await option(maya, en.turn.sound.guide, name).click();
		expect((await put).postDataJSON()).toEqual({ patch: { guideLevelDefault: level } });
		await expect(option(maya, en.turn.sound.guide, name)).toHaveAttribute('aria-checked', 'true');
		await expect.poll(async () => (await settingsOf(maya)).guideLevelDefault).toBe(level);
	}
	await expect(option(maya, en.turn.sound.guide, en.turn.guide.low)).toBeVisible();
});

test('axe finds no WCAG 2.2 AA violation, and nothing scrolls sideways at the phone and wide sizes', async ({
	world
}) => {
	const maya = await world.openPhone('Maya');
	await open(maya);
	const axe = await new AxeBuilder({ page: maya })
		.include(PAGE)
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
	for (const [width, height] of [
		[320, 568],
		[390, 844],
		[820, 1180],
		[1024, 768],
		[1180, 820]
	] as const) {
		await maya.setViewportSize({ width, height });
		await expect(preview(maya)).toBeVisible();
		expect(await maya.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}`).toBe(true);
	}
});
