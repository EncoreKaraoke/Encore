// ENC-NGW-007 on an ENCORE_FIXTURES=1 build: Search in place on the wide canvas (wide.md §4, AT-W-22, AT-W-23). The
// top band's field is Search's: focus puts Recent and Searched tonight in place of the shelves, typing shows results
// under the band, and the states sit there as a warn plate. The search answers are routed here, so each state is the
// one the test names.
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { signColourOf } from '$lib/contract/sign-colour';
import type { Song } from '$lib/contract';
import { en } from '$lib/copy/en';

const TOP = '[data-region="top-band"]';
const SEARCH = '[data-region="search"]';
const w = en.wide.find;
const field = (page: Page) => page.locator(TOP).getByRole('searchbox');
const song = (id: string, title: string): Song => ({
	id,
	title,
	artist: 'ABBA',
	durationSec: 200,
	state: 'ready',
	duet: false,
	hasGuide: false,
	signColour: signColourOf(id)
});
const ok = (route: Route, data: unknown) => route.fulfill({ json: { ok: true, data } });

/** Sam on the canvas at 1180 × 820, the search answers routed: `library` per query, online with nothing. */
async function open(page: Page, library: (q: string) => Song[] | 'fail' = () => []) {
	await page.route('**/api/songs/search?*', (route) => {
		const url = new URL(route.request().url());
		const q = url.searchParams.get('q') ?? '';
		if (!q) return ok(route, { part: 'suggest', recent: ['abba', 'queen'], tonight: ['duets'] });
		if (url.searchParams.get('part') === 'online') return ok(route, { part: 'online', q, online: [], clipped: false });
		const rows = library(q);
		if (rows === 'fail') return route.fulfill({ status: 500, json: { ok: false, code: 'internal' } });
		return ok(route, { part: 'library', q, ready: rows, cant: [], total: rows.length });
	});
	await page.setViewportSize({ width: 1180, height: 820 });
	await page.goto('/?at=arrive&state=joined');
	await expect(page.locator(TOP)).toBeVisible({ timeout: 15_000 });
}

test('AT-W-22: focus puts Recent and Searched tonight in place of the shelves; typing shows results under the band', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page, (q) => (q.startsWith('ab') ? [song('s1', 'Dancing Queen'), song('s2', 'Waterloo')] : []));
	await field(page).click();
	await expect(page).toHaveURL(/\/search$/);
	await expect(field(page)).toBeFocused();
	// One field: Search's own row gives way to the band's, and the shelves to the chips.
	await expect(page.locator(`${SEARCH} [data-region="search-bar"]`)).toHaveCount(0);
	await expect(page.locator('[data-region="discover"]')).toHaveCount(0);
	const suggest = page.locator('[data-region="search-suggest"]');
	await expect(suggest.locator('h2')).toHaveText([en.search.recent, en.search.tonight]);
	await expect(suggest.locator('.chip')).toHaveText(['abba', 'queen', 'duets']);
	await field(page).pressSequentially('abba', { delay: 50 });
	await expect(page).toHaveURL(/\/search\?q=abba$/);
	const rows = page.locator('[data-region="search-results"] [data-song-id]');
	await expect(rows).toHaveCount(2);
	// The results are under the band, in the centre column.
	const band = await page.locator(TOP).boundingBox();
	const first = await rows.first().boundingBox();
	expect(first!.y).toBeGreaterThan(band!.y + band!.height - 1);
	// A chip runs its search in the band's field.
	await field(page).fill('');
	await field(page).press('Enter');
	await suggest.getByRole('button', { name: 'queen' }).click();
	await expect(field(page)).toHaveValue('queen');
	await expect(page).toHaveURL(/\/search\?q=queen$/);
	// Escape in an empty field goes back to the shelves, and the band's field empties with it.
	await field(page).fill('');
	await field(page).press('Enter');
	await field(page).focus();
	await field(page).press('Escape');
	await expect(page.locator('[data-region="discover"]')).toBeVisible();
	await expect(field(page)).toHaveValue('');
});

test('ENC-NGW-007: Tabbing through the band keeps the page (WCAG 3.2.1); a key in the field opens Search', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page, (q) => (q.startsWith('ab') ? [song('s1', 'Dancing Queen')] : []));
	await field(page).focus();
	await expect(field(page)).toBeFocused();
	for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
	await expect(page).toHaveURL(/\/\?at=arrive&state=joined$/);
	await expect(page.locator('[data-region="discover"]')).toBeVisible();
	await field(page).focus();
	await page.keyboard.type('ab', { delay: 50 });
	await expect(page).toHaveURL(/\/search\?q=ab$/);
	await expect(field(page)).toBeFocused();
	await expect(page.locator('[data-region="search-results"] [data-song-id]')).toHaveCount(1);
});

test("AT-W-23: no match, didn't load and online paused sit under the band; loading is skeleton rows", async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	let held: (() => void) | null = null;
	await open(page, (q) => (q === 'fail' ? 'fail' : q === 'abba' ? [song('s1', 'Dancing Queen')] : []));
	// Loading: the library part held, the column is skeleton rows.
	await page.route('**/api/songs/search?q=slow&part=library', async (route) => {
		await new Promise<void>((done) => (held = done));
		await route.fulfill({ json: { ok: true, data: { part: 'library', q: 'slow', ready: [], cant: [], total: 0 } } });
	});
	await page.goto('/search?q=slow');
	await expect(page.locator(`${SEARCH} [data-loading="rows"]`)).toBeVisible({ timeout: 10_000 });
	held!();
	// No match: the line, and the crates to Try.
	await expect(page.getByRole('heading', { name: w.noMatch('slow') })).toBeVisible();
	await expect(page.locator('[data-region="search-empty"] h3')).toHaveText(w.try);
	// Didn't load: the warn plate, its Try again.
	await page.goto('/search?q=fail');
	const plate = page.locator(`${SEARCH} .warn-plate[role="alert"]`);
	await expect(plate).toContainText(w.error);
	await expect(plate.getByRole('button', { name: en.state.tryAgain })).toBeVisible();
	// Online paused: the plate over the songs here, said once.
	await page.goto('/search?q=abba');
	await expect(page.locator('[data-region="search-results"] [data-song-id="s1"]')).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.context().setOffline(true);
	const paused = page.locator('[data-region="online-paused"]');
	await expect(paused).toHaveText(en.search.paused, { timeout: 8_000 });
	await expect(paused).toHaveCount(1);
	await expect(page.locator('[data-group="online"]')).toHaveCount(0);
	await expect(page.locator('[data-region="search-results"] [data-song-id="s1"]')).toBeVisible();
	await page.context().setOffline(false);
});

test('ENC-NGW-007: under 37.5em Search keeps its own row and the phone copy', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page);
	await page.setViewportSize({ width: 599, height: 900 });
	await page.goto('/search');
	await expect(page.locator(`${SEARCH} [data-region="search-bar"] input`)).toBeFocused({ timeout: 10_000 });
	// ENC-NGSR-001: the phone's Keywords follow (Sung before, for Sam who's joined).
	await expect(page.locator('[data-region="search-suggest"] h2')).toHaveText([
		en.search.recent,
		en.search.tonight,
		en.search.keywords
	]);
});

// The states at wide.md's two shot sizes, against baselines, so a drift fails here. WIDE_SEARCH_SHOTS=<dir> also writes
// them out as the PR's frames.
test('shots: focus, results, no match, didn’t load and paused at 1180 × 820 and 820 × 1180', async ({ world }) => {
	const dir = process.env.WIDE_SEARCH_SHOTS;
	const page = await world.openPhone('Sam');
	const abba = ['Dancing Queen', 'Waterloo', 'Mamma Mia', 'Take a Chance on Me', 'Fernando'];
	await open(page, (q) => (q === 'fail' ? 'fail' : q === 'abba' ? abba.map((t, i) => song(`s${i}`, t)) : []));
	for (const [width, height] of [
		[1180, 820],
		[820, 1180]
	] as const) {
		await page.setViewportSize({ width, height });
		const shot = async (name: string) => {
			await page.waitForLoadState('networkidle');
			await expect(page).toHaveScreenshot(`search-${name}-${width}x${height}.png`, { animations: 'disabled' });
			if (dir) await page.screenshot({ path: `${dir}/${name}-${width}.png`, animations: 'disabled' });
		};
		await page.goto('/?at=arrive&state=joined');
		await field(page).click();
		await expect(page.locator('[data-region="search-suggest"] .chip').first()).toBeVisible();
		await shot('focus');
		await field(page).pressSequentially('abba', { delay: 50 });
		await expect(page.locator('[data-region="search-results"] [data-song-id]')).toHaveCount(abba.length);
		await shot('search');
		await page.goto('/search?q=abbba');
		await expect(page.locator('[data-region="search-empty"]')).toBeVisible();
		await shot('nomatch');
		await page.goto('/search?q=fail');
		await expect(page.locator(`${SEARCH} .warn-plate`)).toBeVisible();
		await shot('searcherr');
		await page.goto('/search?q=abba');
		await expect(page.locator('[data-region="search-results"] [data-song-id]').first()).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="online-paused"]')).toBeVisible({ timeout: 8_000 });
		// Offline, so the page never goes network-idle: the shot without the wait.
		await expect(page).toHaveScreenshot(`search-paused-${width}x${height}.png`, { animations: 'disabled' });
		if (dir) await page.screenshot({ path: `${dir}/paused-${width}.png`, animations: 'disabled' });
		await page.context().setOffline(false);
	}
});
