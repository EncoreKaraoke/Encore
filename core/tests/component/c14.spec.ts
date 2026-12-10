// C-14 Add songs to a crate on the gallery (C-14 §3-§11, D-09, D-10, D-36, D-42), part 1 (#2064): the sheet on a held
// API at 320, 390, 768 and 1280, 100 % and 130 %, under quality(page) and axe; the pinned footer; the history list
// without the crate's songs; search and its <mark>; one add-many with its toast and Undo; a failed save; locked;
// offline; the keyboard path; reduced motion.
// shortcut: the /room/crates/[id]/add route tests (AT-03's history, AT-04's parity, AT-07's C-13 count, AT-10's C-24)
// land with part 2, over C-13 (#2063).
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { toastSaying } from '../playwright/world/toast';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { frameQuery } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';
import { splitDots } from '$lib/copy/sep';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIZES = {
	p320: { width: 320, height: 640, frame: 'phone' },
	p390: { width: 390, height: 844, frame: 'phone' },
	t768: { width: 768, height: 1024, frame: 'phone' },
	w1280: { width: 1280, height: 800, frame: 'wide' }
} as const;
type Size = keyof typeof SIZES;
const a = en.room.addSongs;
const BELTERS = ['bohemian', 'hey-jude', 'wannabe', 'valerie', 'jolene', 'rolling', 'sweet-caroline'];

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=AddSongsSheet', '[data-c14]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

async function openC14(
	page: Page,
	o: { size?: Size; text?: 100 | 130; state?: string; reduceMotion?: boolean } = {}
): Promise<void> {
	const size = SIZES[o.size ?? 'p390'];
	await page.setViewportSize({ width: size.width, height: size.height });
	await page.emulateMedia({ reducedMotion: o.reduceMotion ? 'reduce' : 'no-preference' });
	await watchQuality(page);
	const q = frameQuery({
		frame: size.frame,
		text: o.text ?? 100,
		phase: 'peak',
		reduceMotion: !!o.reduceMotion,
		section: 'AddSongsSheet'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}${o.state ? `&c14=${o.state}` : ''}`, {
		waitUntil: 'networkidle'
	});
	await page.locator('[data-c14]').waitFor();
	if (o.state) await expect(sheet(page).locator('[data-region="crate-picks"]')).toBeVisible();
}

/** Tab forward until `target` has focus, in at most `max` presses: the sheet's scrolling body is a stop of its own
 *  when it scrolls (SC 2.1.1), so the count between two stops depends on the size. */
async function tabTo(page: Page, target: ReturnType<Page['locator']>, max = 3): Promise<void> {
	for (let i = 0; i < max; i++) {
		await page.keyboard.press('Tab');
		if (await target.evaluate((el) => el === document.activeElement)) return;
	}
	await expect(target).toBeFocused();
}

const sheet = (page: Page) => page.locator('[data-screen="C-14"]');
const rows = (page: Page) => sheet(page).locator('[data-region="crate-picks"] button[aria-pressed]');
const add = (page: Page) => sheet(page).locator('[data-add]');
const calls = async (page: Page) =>
	JSON.parse((await page.locator('[data-c14-calls]').getAttribute('data-c14-calls'))!) as {
		add: string[][];
		undo: string[];
		fail: string[];
	};
async function tick(page: Page, n: number): Promise<void> {
	for (let i = 0; i < n; i++) await rows(page).nth(i).click();
}

async function check(page: Page, surface: 'phone' | 'wide', walk: boolean): Promise<string[]> {
	const q = await quality(page, { surface, ...(walk ? {} : { skip: ['focus'] as const }) });
	const axe = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
	return [
		...(q.length ? [formatFailures(q)] : []),
		...axe.violations.map((v) => `[axe ${v.id}] ${v.help}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
	];
}

for (const size of Object.keys(SIZES) as Size[])
	for (const text of [100, 130] as const)
		test(`C-14-AT-02: the sheet passes quality and axe at ${size}, text ${text}; rows 64, field 16, clear 44`, async ({
			page
		}) => {
			test.setTimeout(120_000);
			const found: string[] = [];
			await openC14(page, { size, text, state: 'default' });
			for (const f of await check(page, SIZES[size].frame, text === 100)) found.push(`history: ${f}`);
			await sheet(page).getByRole('textbox', { name: en.room.addSongs.searchLabel }).fill('dan');
			await expect(sheet(page).getByText(a.matches)).toBeVisible();
			for (const f of await check(page, SIZES[size].frame, false)) found.push(`matches: ${f}`);
			expect(found, found.join('\n')).toEqual([]);
			expect((await rows(page).first().boundingBox())!.height).toBeGreaterThanOrEqual(64);
			const px = await sheet(page)
				.getByRole('textbox', { name: en.room.addSongs.searchLabel })
				.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
			expect(px).toBeGreaterThanOrEqual(16);
			const clear = (await sheet(page).getByRole('button', { name: en.search.clear }).boundingBox())!;
			expect(Math.min(clear.width, clear.height)).toBeGreaterThanOrEqual(44);
		});

test('C-14-AT-01: at 320 and 130 % text with 6 ticked, "Add 6 songs" is in view without scrolling', async ({
	page
}) => {
	await openC14(page, { size: 'p320', text: 130, state: 'default' });
	await tick(page, 6);
	await expect(add(page)).toHaveText(a.addN(6));
	await expect(add(page)).toBeInViewport({ ratio: 1 });
});

test("C-14-AT-05: the history heading, at most 12 rows, none of the crate's 7 songs", async ({ page }) => {
	await openC14(page, { state: 'default' });
	await expect(sheet(page).getByRole('heading', { name: a.title('Belters') })).toBeVisible();
	await expect(sheet(page).getByText(a.history)).toBeVisible();
	await expect(rows(page).first()).toBeVisible();
	const ids = await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-song')));
	expect(ids.length).toBeGreaterThan(0);
	expect(ids.length).toBeLessThanOrEqual(12);
	for (const id of BELTERS) expect(ids).not.toContain(id);
	// A row says what isn't ready after the artist.
	await expect(sheet(page).locator('[data-song="wonderwall"]')).toContainText(` · ${a.needsPrep}`);
	await expect(sheet(page).locator('[data-song="africa"]')).toContainText(` · ${a.cant}`);
	await expect(sheet(page).locator('[data-song="i-will-survive"]')).toContainText(` · ${a.held}`);
});

test('C-14-AT-06: "dan" shows Matches with Dancing Queen\'s "Dan" in a <mark>; clearing returns the history', async ({
	page
}) => {
	await openC14(page, { state: 'default' });
	await sheet(page).getByRole('textbox', { name: en.room.addSongs.searchLabel }).fill('dan');
	await expect(sheet(page).getByText(a.matches)).toBeVisible();
	await expect(sheet(page).locator('[data-song="dancing-queen"] mark').first()).toHaveText('Dan');
	// The online part, after the library's: a song the box would fetch, so it needs prep (§5 Online results).
	await expect(sheet(page).locator('[data-song="on-dancing-own"]')).toContainText(a.needsPrep);
	const ids = await sheet(page)
		.locator('[data-song]')
		.evaluateAll((els) => els.map((e) => e.getAttribute('data-song')));
	expect(ids.indexOf('on-dancing-own')).toBeGreaterThan(ids.indexOf('dancing-queen'));
	await sheet(page).getByRole('button', { name: en.search.clear }).click();
	await expect(sheet(page).getByText(a.history)).toBeVisible();
	// A typed query with no match says so.
	await sheet(page).getByRole('textbox', { name: en.room.addSongs.searchLabel }).fill('zzz');
	await expect(sheet(page)).toContainText(a.none);
});

test('C-14-AT-07: tick 6, Add: one add-many with the 6 ids in tick order; the toast and its Undo', async ({ page }) => {
	await openC14(page, { state: 'default' });
	await tick(page, 6);
	const ticked = await rows(page).evaluateAll((els) =>
		els.filter((e) => e.getAttribute('aria-pressed') === 'true').map((e) => e.getAttribute('data-song'))
	);
	await add(page).click();
	await expect(sheet(page)).toHaveCount(0);
	expect((await calls(page)).add).toEqual([ticked]);
	const toast = toastSaying(page, a.added(6, 'Belters'));
	await expect(toast).toBeVisible();
	await page.getByRole('button', { name: en.toast.undo }).click();
	await expect.poll(async () => (await calls(page)).undo).toEqual(['undo-1']);
});

test('C-14-AT-08: with nothing ticked, Add songs is off and a tap says "Tick songs first" (P3)', async ({ page }) => {
	await openC14(page, { state: 'default' });
	await expect(add(page)).toBeDisabled();
	await expect(add(page)).toHaveText(a.add);
	await expect(add(page)).toHaveAccessibleDescription(a.tickFirst);
	await tick(page, 1);
	await expect(add(page)).toBeEnabled();
	await expect(add(page)).toHaveText(a.addN(1));
	// A tick survives a new query (§11): the count stays.
	await sheet(page).getByRole('textbox', { name: en.room.addSongs.searchLabel }).fill('zzz');
	await expect(add(page)).toHaveText(a.addN(1));
});

test("C-14: ticks stop at one add-many's 50, and the footer says so", async ({ page }) => {
	await openC14(page, { state: 'default' });
	const field = sheet(page).getByRole('textbox', { name: en.room.addSongs.searchLabel });
	const limit = sheet(page).locator('[data-limit]');
	for (const tens of ['0', '1', '2', '3', '4']) {
		await field.fill(`Filler ${tens}`);
		// The field reports 150 ms after the last key: wait for this query's rows, not the last one's.
		await expect(rows(page).first()).toContainText(`Filler ${tens}0`);
		await expect(rows(page)).toHaveCount(10);
		for (const row of await rows(page).all()) await row.click();
	}
	await expect(add(page)).toHaveText(a.addN(50));
	await expect(limit).toHaveText(a.limit(50));
	await field.fill('Filler 5');
	await expect(rows(page).first()).toContainText('Filler 50');
	await rows(page).first().click();
	await expect(rows(page).first()).toHaveAttribute('aria-pressed', 'false');
	await expect(add(page)).toHaveText(a.addN(50));
	// One untick takes the note away.
	await field.fill('Filler 0');
	await expect(rows(page).first()).toContainText('Filler 00');
	await rows(page).first().click();
	await expect(limit).toHaveCount(0);
});

test('C-14-AT-09: a save that fails toasts "Couldn\'t save · Try again"; the sheet stays with its 6 ticked', async ({
	page
}) => {
	await openC14(page, { state: 'save-fails' });
	await tick(page, 6);
	await add(page).click();
	// The toast's line is a DotLine (#4111): its dot is a `::before`, so its text is the items run together.
	await expect(page.getByText(splitDots(en.state.couldntSave).join(''))).toBeVisible();
	await expect(sheet(page)).toBeVisible();
	await expect(rows(page).and(page.locator('[aria-pressed="true"]'))).toHaveCount(6);
	await expect(add(page)).toHaveText(a.addN(6));
});

test('C-14-AT-10: locked closes the sheet for the page to explain; offline keeps ticking and holds Add', async ({
	page
}) => {
	await openC14(page, { state: 'locked' });
	await tick(page, 1);
	await add(page).click();
	await expect(sheet(page)).toHaveCount(0);
	expect((await calls(page)).fail).toEqual(['locked']);
	await openC14(page, { state: 'offline' });
	await tick(page, 2);
	await expect(rows(page).and(page.locator('[aria-pressed="true"]'))).toHaveCount(2);
	await expect(add(page)).toBeDisabled();
	// Lean P3 (#3695): offline, Add's reason is the button's own, a toast on tap and its description.
	await expect(add(page)).toHaveAccessibleDescription(en.state.conn.tapToast);
	// A tap held offline adds nothing and toasts the reason.
	await add(page).click({ force: true });
	await expect(toastSaying(page, en.state.conn.tapToast)).toBeVisible();
	expect((await calls(page)).add).toEqual([]);
});

test('C-14 §5: a first night has no history to show; a failed search offers Try again', async ({ page }) => {
	await openC14(page, { state: 'first-night' });
	await expect(sheet(page)).toContainText(a.none);
	await openC14(page, { state: 'search-fails' });
	await sheet(page).getByRole('textbox', { name: en.room.addSongs.searchLabel }).fill('dan');
	await expect(sheet(page)).toContainText(en.search.error);
	await expect(sheet(page).getByRole('button', { name: en.state.tryAgain })).toBeVisible();
});

test('C-14-AT-11: the keyboard path: title, field, a row ticked by Space, Add by Enter; Esc clears then closes', async ({
	page
}) => {
	await openC14(page);
	const opener = page.locator('[data-open="default"]');
	await opener.focus();
	await page.keyboard.press('Enter');
	await expect(sheet(page).getByRole('heading', { name: a.title('Belters') })).toBeFocused();
	await expect(rows(page).first()).toBeVisible();
	await tabTo(page, sheet(page).getByRole('textbox', { name: en.room.addSongs.searchLabel }));
	await page.keyboard.type('dan');
	await expect(sheet(page).getByText(a.matches)).toBeVisible();
	await tabTo(page, rows(page).first());
	await page.keyboard.press('Space');
	await expect(rows(page).first()).toHaveAttribute('aria-pressed', 'true');
	// Esc with a query clears it first and the sheet stays.
	await sheet(page).getByRole('textbox', { name: en.room.addSongs.searchLabel }).focus();
	await page.keyboard.press('Escape');
	await expect(sheet(page).getByRole('textbox', { name: en.room.addSongs.searchLabel })).toHaveValue('');
	await expect(sheet(page)).toBeVisible();
	await expect(add(page)).toHaveText(a.addN(1));
	await add(page).focus();
	await page.keyboard.press('Enter');
	await expect(sheet(page)).toHaveCount(0);
	expect((await calls(page)).add).toHaveLength(1);
	// Esc on an empty field closes, and focus goes back to the opener.
	await opener.focus();
	await page.keyboard.press('Enter');
	await expect(rows(page).first()).toBeVisible();
	await sheet(page).getByRole('textbox', { name: en.room.addSongs.searchLabel }).focus();
	await page.keyboard.press('Escape');
	await expect(sheet(page)).toHaveCount(0);
	await expect(opener).toBeFocused();
});

test('C-14-AT-12: with reduced motion, opening runs no animation', async ({ page }) => {
	await openC14(page, { state: 'default', reduceMotion: true });
	const running = await page.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running').length);
	expect(running).toBe(0);
});

// The PR's frames: C14_SHOTS=<dir> writes them; any other run skips this.
test('frames: history, 6 ticked and matches at 390; 6 ticked at 320 130 %; 1280', async ({ page }) => {
	const dir = process.env.C14_SHOTS;
	test.skip(!dir, 'C14_SHOTS not set');
	await openC14(page, { state: 'default', reduceMotion: true });
	await page.screenshot({ path: `${dir}/c14-history-p390.png` });
	await tick(page, 6);
	await page.screenshot({ path: `${dir}/c14-ticked-p390.png` });
	await sheet(page).getByRole('textbox', { name: en.room.addSongs.searchLabel }).fill('dan');
	await expect(sheet(page).getByText(a.matches)).toBeVisible();
	await page.screenshot({ path: `${dir}/c14-matches-p390.png` });
	await openC14(page, { size: 'p320', text: 130, state: 'default', reduceMotion: true });
	await tick(page, 6);
	await page.screenshot({ path: `${dir}/c14-ticked-p320-t130.png` });
	await openC14(page, { size: 'w1280', state: 'default', reduceMotion: true });
	await page.screenshot({ path: `${dir}/c14-history-w1280.png` });
});
