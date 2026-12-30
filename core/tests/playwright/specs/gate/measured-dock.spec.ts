/*
 * CLAIM 3, on the new Now bar (G-18, C-NOW-02) since the switch (#2007): the bar publishes its REAL measured height
 * as --dock-h, the same on every switched surface; every page column reserves it, so nothing is under the bar at
 * full scroll; and the home-indicator inset is composed exactly once, inside that height.
 *
 * ONE TEST, because two arms compare readings: the token across surfaces, and the bar with and without an inset.
 * Every arm is soft. The 1px tolerances are rounding (a rem token against a sub-pixel rect); the defects these
 * arms catch are a missing or doubled inset (34px) or a stale token (a whole row).
 * The old dock's version (states A-F on the old home) went with the old home; its keyboard arm is now-bar's
 * C-NOW-03.
 */
import { test, expect } from '../../world/fixtures';
import { FLOORS, SIMULATED_BOTTOM_INSET } from './measured-design-register';
import { setSafeAreaInsets } from './measured-design-support';
import type { Page } from '@playwright/test';

const BAR = '[data-region="nowbar"]';
// Not /line: on a phone it is Now (ENC-NGBE-090), which has no Now bar.
const SURFACES = ['/', '/search', '/crates', '/playlists', '/you'];

interface Reading {
	token: number;
	bar: number;
	reserve: number;
	/** The page content's bottom minus the bar's top, at full scroll: > 0 is content under the bar. */
	under: number;
}

let readings = 0;

async function read(page: Page): Promise<Reading> {
	readings++;
	await page.locator(BAR).first().waitFor({ state: 'attached', timeout: 15_000 });
	// /search focuses its field on arrival (G-06), which hides the bar for the keyboard (C-NOW-03): measure it at rest.
	await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
	await page.locator(BAR).first().waitFor({ state: 'visible', timeout: 15_000 });
	// Two frames: the ResizeObserver publishes after layout.
	await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
	return page.evaluate((sel) => {
		const root = document.documentElement;
		const rem = parseFloat(getComputedStyle(root).fontSize) || 16;
		const token = parseFloat(root.style.getPropertyValue('--dock-h')) * rem;
		const bar = document.querySelector(sel)!.getBoundingClientRect();
		const col = document.querySelector<HTMLElement>('.enc-shell-page')!;
		window.scrollTo(0, root.scrollHeight);
		const reserve = parseFloat(getComputedStyle(col).paddingBottom);
		const under = col.getBoundingClientRect().bottom - reserve - bar.top;
		return { token, bar: bar.height, reserve, under };
	}, BAR);
}

test('CLAIM 3 the Now bar publishes its measured height once, every column reserves it, the inset composed once', async ({
	world
}) => {
	const page = await world.openPhone(`Dock${Date.now() % 1_000_000}`);
	const tokens = new Map<string, number>();

	for (const path of SURFACES) {
		await page.goto(path);
		const r = await read(page);
		tokens.set(path, r.token);
		expect.soft(r.token, `${path}: --dock-h is published`).toBeGreaterThan(0);
		expect
			.soft(Math.abs(r.token - r.bar), `${path}: --dock-h ${r.token} = the bar's height ${r.bar}`)
			.toBeLessThanOrEqual(1);
		expect.soft(Math.abs(r.reserve - r.token), `${path}: the column reserves --dock-h`).toBeLessThanOrEqual(1);
		expect.soft(r.under, `${path}: content ends above the bar at full scroll`).toBeLessThanOrEqual(1);
	}
	const values = [...tokens.values()];
	expect
		.soft(Math.max(...values) - Math.min(...values), `one --dock-h on every surface: ${JSON.stringify([...tokens])}`)
		.toBeLessThanOrEqual(1);

	// The inset: the bar grows by exactly the inset (once, not twice, not zero), and the token follows it.
	await page.goto('/');
	const flat = await read(page);
	await setSafeAreaInsets(page, { bottom: SIMULATED_BOTTOM_INSET });
	// A compositor-side change, with no event to wait on: the cascade re-resolves and repaints first.
	await page.waitForTimeout(800);
	const inset = await read(page);
	expect
		.soft(
			Math.abs(inset.bar - flat.bar - SIMULATED_BOTTOM_INSET),
			`the bar grows by the ${SIMULATED_BOTTOM_INSET}px inset once`
		)
		.toBeLessThanOrEqual(1);
	expect.soft(Math.abs(inset.token - inset.bar), '--dock-h carries the inset').toBeLessThanOrEqual(1);
	expect.soft(inset.under, 'content ends above the inset bar at full scroll').toBeLessThanOrEqual(1);
	expect(readings, 'the drive read the bar on every surface').toBeGreaterThanOrEqual(FLOORS.dockReadings);
});
