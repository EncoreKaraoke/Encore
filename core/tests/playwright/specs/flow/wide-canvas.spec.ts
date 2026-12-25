// ENC-NGW-001 on an ENCORE_FIXTURES=1 build: the wide canvas (top band, centre column, Line pane, band) from
// breakpoint.tablet up (AT-W-35: 600 px is the canvas). `theo` has Sam's Valerie 3rd in the line.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';

const TOP = '[data-region="top-band"]';
const PANE = '[data-region="line-pane"]';
const BAND = '[data-region="nowbar"]';
const CENTRE = '[data-shell="wide"]';
const fold = (page: Page) => page.getByRole('button', { name: 'Collapse Line' });
const door = (page: Page) => page.getByRole('button', { name: 'Open Line' });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
const widthRem = (page: Page, sel: string) =>
	page
		.locator(sel)
		.evaluate(
			(el) => el.getBoundingClientRect().width / parseFloat(getComputedStyle(document.documentElement).fontSize)
		);

async function open(page: Page, w: number, h: number, at = 'arrive&state=joined') {
	await page.setViewportSize({ width: w, height: h });
	await page.goto(`/?at=${at}`);
	await expect(page.locator(TOP)).toBeVisible({ timeout: 15_000 });
}

test('AT-W-01: the canvas renders from 37.5em with nothing sideways; under it the phone shell', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, 1180, 820);
	for (const sel of [TOP, CENTRE, PANE, BAND]) await expect(page.locator(sel)).toBeVisible();
	await expect(page.locator('nav[aria-label="Main"]')).toHaveCount(0);
	expect(await sideways(page)).toBe(false);
	await page.setViewportSize({ width: 600, height: 960 });
	await expect(page.locator(TOP)).toBeVisible();
	expect(await sideways(page)).toBe(false);
	await page.setViewportSize({ width: 599, height: 960 });
	await expect(page.locator('[data-shell="phone"]')).toHaveCount(1);
	await expect(page.locator(TOP)).toHaveCount(0);
});

test('AT-W-02: the fold is kept on this device, and folded the Tonight bar labels your songs by place', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page, 1180, 820, 'theo');
	await expect(page.locator('[data-region="tonight"]')).toHaveCount(0);
	await fold(page).click();
	await expect(page.locator(PANE)).toHaveCount(0);
	await page.reload();
	await expect(door(page)).toBeVisible({ timeout: 15_000 });
	await expect(page.locator(PANE)).toHaveCount(0);
	const tonight = page.locator('[data-region="tonight"]');
	await expect(tonight.locator('.seg.mine[data-place="3"]')).toHaveText('3');
	await expect(tonight.getByRole('img')).toHaveAttribute('aria-label', /3/);
	await door(page).click();
	await expect(page.locator(PANE)).toBeVisible();
	await expect(tonight).toHaveCount(0);
});

test('AT-W-03: at 820 × 1180 the Line is 18rem and Surprise me is its icon alone', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, 820, 1180);
	expect(await widthRem(page, PANE)).toBeCloseTo(18, 1);
	const surprise = page.locator(TOP).getByRole('link', { name: 'Surprise me' });
	await expect(surprise).toBeVisible();
	await expect(surprise.locator('.lbl')).toHaveCSS('clip-path', 'inset(50%)');
	expect(await sideways(page)).toBe(false);
});

// The canvas's drift test: at wide.md's shot sizes, its rest (Line open) and collapsed (Line folded, Tonight bar)
// states against committed baselines, which the PR that changes them checks against the r6 shots
// (`r6-spot-rest-*`, `r6-spot-collapsed-*`). A canvas change that moves a pixel updates its baseline in that PR.
for (const [w, h] of [
	[1180, 820],
	[820, 1180]
] as const)
	test(`ENC-NGW-001: the canvas at rest and collapsed at ${w} × ${h} matches its baselines`, async ({ world }) => {
		const page = await world.openPhone('Sam');
		await open(page, w, h);
		await expect(page.locator(PANE)).toBeVisible();
		// The Yours row's three counts arrive after the paint (hidden under 64em, but there): shoot once all are in.
		await expect(page.locator('[data-region="yours"] .n')).toHaveCount(3);
		await expect(page).toHaveScreenshot(`canvas-rest-${w}x${h}.png`, { animations: 'disabled' });
		await fold(page).click();
		await expect(page.locator('[data-region="tonight"]')).toBeVisible();
		await expect(page).toHaveScreenshot(`canvas-collapsed-${w}x${h}.png`, { animations: 'disabled' });
	});

test('AT-W-35: one pane at a time under 46em, the Line folded until opened; two panes at 744', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, 600, 960);
	await expect(page.locator(PANE)).toHaveCount(0);
	await expect(page.locator(BAND).getByRole('button', { name: 'Open Line' })).toContainText(/\d/);
	await expect(page.locator(CENTRE)).toBeVisible();
	await door(page).click();
	await expect(page.locator(PANE)).toBeVisible();
	await expect(page.locator(CENTRE)).toBeHidden();
	await fold(page).click();
	await expect(page.locator(CENTRE)).toBeVisible();
	expect(await sideways(page)).toBe(false);
	await open(page, 744, 1133);
	await door(page).click();
	await expect(page.locator(PANE)).toBeVisible();
	await expect(page.locator(CENTRE)).toBeVisible();
	expect(await sideways(page)).toBe(false);
});

test('#6090: a cold /line on the canvas keeps its URL, the Line pane open in the drawer’s place', async ({ world }) => {
	// At 600 the Line starts folded, so the open pane is the cold drawer's doing.
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 600, height: 960 });
	await page.goto('/line?view=mine');
	await expect(page.locator(PANE)).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('[data-region="side-panel"]')).toBeHidden();
	await page.waitForTimeout(500);
	expect(new URL(page.url()).pathname).toBe('/line');
	expect(new URL(page.url()).searchParams.get('view')).toBe('mine');
});
