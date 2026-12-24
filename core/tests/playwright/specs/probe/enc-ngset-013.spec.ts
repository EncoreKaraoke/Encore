// ENC-NGSET-013 (style guide §15, settings.md §2, NG-072): SettingsSplit in the /components/enc gallery, on the dev
// server (no screen uses it until ENC-NGSET-014). AT-SET-29 list and detail, AT-SET-30 a deeper page and back,
// AT-SET-31 the keyboard and no sideways scroll at the three wide sizes; the 64em fallback (one pane, Esc).
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../../world/gallery';
import { en } from '$lib/copy/en';

test.describe.configure({ mode: 'serial' });

const SECTION = '[data-section="SettingsSplit"]';
const TITLE = en.room.hub.title;
const CRATES = en.host.control.crates.label;
const WIDE = [
	{ width: 1180, height: 820 },
	{ width: 1024, height: 768 }
];

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, size: { width: number; height: number }) {
	await page.setViewportSize(size);
	await gallery.open(page, '/components/enc/frame?frame=wide&section=SettingsSplit', SECTION);
}
const list = (page: Page) => page.locator(SECTION).getByRole('navigation', { name: TITLE });
const row = (page: Page, name: string) => list(page).getByRole('link', { name });
const detail = (page: Page, name: string) => page.locator(SECTION).getByRole('region', { name });
/** Crates' one crate, the row that goes a page deeper. */
const duets = (page: Page) => detail(page, CRATES).getByRole('link', { name: /^Duets/ });

for (const size of WIDE) {
	test(`AT-SET-29 at ${size.width}: the right is blank until a row is picked; the picked row lights and fills it`, async ({
		page
	}) => {
		await open(page, size);
		await expect(list(page)).toBeVisible();
		await expect(page.locator(`${SECTION} [role="region"]`)).toHaveCount(0);
		await expect(page.locator(`${SECTION} [aria-current]`)).toHaveCount(0);
		await row(page, CRATES).click();
		await expect(row(page, CRATES)).toHaveAttribute('aria-current', 'page');
		await expect(page.locator(`${SECTION} [aria-current]`)).toHaveCount(1);
		await expect(detail(page, CRATES)).toBeVisible();
		// No title of its own: the lit row names it.
		await expect(detail(page, CRATES).getByRole('heading')).toBeHidden();
		const chev = await row(page, CRATES)
			.locator('.chev')
			.evaluate((el) => getComputedStyle(el).opacity);
		expect(chev).toBe('0');
		// The list stays where it was, beside the page.
		const [l, d] = await Promise.all([list(page).boundingBox(), detail(page, CRATES).boundingBox()]);
		expect(d!.x).toBeGreaterThan(l!.x + l!.width);
	});
}

test('AT-SET-30: a deeper page has one back row naming it; back returns to the parent with the row lit and focused', async ({
	page
}) => {
	await open(page, WIDE[0]!);
	await row(page, CRATES).click();
	await duets(page).click();
	const deep = detail(page, 'Duets');
	await expect(deep).toBeVisible();
	await expect(deep.getByRole('button', { name: 'Duets' })).toBeVisible();
	await expect(row(page, CRATES)).toHaveAttribute('aria-current', 'page');
	await deep.getByRole('button', { name: 'Duets' }).click();
	await expect(detail(page, CRATES)).toBeVisible();
	await expect(row(page, CRATES)).toHaveAttribute('aria-current', 'page');
	await expect(row(page, CRATES)).toBeFocused();
});

test('AT-SET-31: ↑ ↓ move through the rows and controls; Enter opens a row and focus moves to the right side', async ({
	page
}) => {
	await open(page, WIDE[0]!);
	await list(page).getByRole('switch').focus();
	const seen: string[] = [];
	for (let i = 0; i < 6; i++) {
		await page.keyboard.press('ArrowDown');
		seen.push(await page.evaluate(() => (document.activeElement as HTMLElement).innerText.trim().split('\n')[0]!));
		if (seen.at(-1) === CRATES) break;
	}
	expect(seen.at(-1)).toBe(CRATES);
	await page.keyboard.press('ArrowUp');
	await expect(row(page, en.host.control.screens.label)).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(detail(page, CRATES)).toBeVisible();
	await expect(duets(page)).toBeFocused();
});

test('axe (WCAG 2.2 AA) passes with nothing open, a row open and a deeper page open', async ({ page }) => {
	await open(page, WIDE[0]!);
	const violations = async () =>
		(
			await new AxeBuilder({ page })
				.include(SECTION)
				.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
				.analyze()
		).violations.map((v) => v.id);
	expect(await violations()).toEqual([]);
	await row(page, CRATES).click();
	expect(await violations()).toEqual([]);
	await duets(page).click();
	expect(await violations()).toEqual([]);
});

for (const size of [...WIDE, { width: 820, height: 1180 }])
	test(`AT-SET-31 at ${size.width} × ${size.height}: nothing scrolls sideways, open or not`, async ({ page }) => {
		await open(page, size);
		const wide = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
		expect(await wide()).toBe(false);
		await row(page, CRATES).click();
		expect(await wide()).toBe(false);
	});

// The PR's frames: SPLIT_SHOTS=<dir> writes them; any other run skips this.
test('frames: Crates open and Duets deeper at 1180 × 820, and Crates at 820 × 1180', async ({ page }) => {
	const dir = process.env.SPLIT_SHOTS;
	test.skip(!dir, 'SPLIT_SHOTS not set');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await open(page, WIDE[0]!);
	await row(page, CRATES).click();
	await page.screenshot({ path: `${dir}/split-crates-1180.png` });
	await duets(page).click();
	await page.screenshot({ path: `${dir}/split-duets-1180.png` });
	await open(page, { width: 820, height: 1180 });
	await row(page, CRATES).click();
	await page.screenshot({ path: `${dir}/split-crates-820.png` });
});

test('under 64em: one pane at a time; the open page has one back to the list, and Esc goes back to the row', async ({
	page
}) => {
	await open(page, { width: 820, height: 1180 });
	await row(page, CRATES).click();
	await expect(list(page)).toBeHidden();
	const page1 = detail(page, CRATES);
	await expect(page1.getByRole('heading', { name: CRATES })).toBeVisible();
	await expect(page1.getByRole('button', { name: TITLE })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(list(page)).toBeVisible();
	await expect(row(page, CRATES)).toBeFocused();
	// A deeper page's back goes to its parent page, not the list; its small back row hides (one header).
	await row(page, CRATES).click();
	await duets(page).click();
	await expect(detail(page, 'Duets').getByRole('button', { name: 'Duets' })).toBeHidden();
	await detail(page, 'Duets').getByRole('button', { name: CRATES }).click();
	await expect(detail(page, CRATES)).toBeVisible();
	await expect(list(page)).toBeHidden();
});
