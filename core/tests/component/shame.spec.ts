// G-06 §12 (D-49): the banned-song popup on the gallery (section ShamePopup). The search page (G-06), the crate (G-08)
// and the song sheet (G-10) mount the same popup when they ship; their own specs then cover the settle and the Add.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { frameQuery } from '$lib/gallery/enc/registry';
import { DEFAULT_SHAME_PHRASES } from '$lib/contract';
import { en } from '$lib/copy/en';

/** `SHAME_SHOTS=<dir>` writes each frame there, for the PR. */
const SHOTS = process.env.SHAME_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIZES = { p320: { width: 320, height: 640 }, p390: { width: 390, height: 844 } } as const;

test.describe.configure({ mode: 'default' });
test.use({ serviceWorkers: 'block' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=ShamePopup', '[data-demo=settle]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

async function open(page: Page, o: { size?: keyof typeof SIZES; text?: 100 | 130; reduce?: boolean } = {}) {
	await page.setViewportSize(SIZES[o.size ?? 'p390']);
	await page.emulateMedia({ reducedMotion: o.reduce ? 'reduce' : 'no-preference' });
	const q = frameQuery({
		frame: 'phone',
		text: o.text ?? 100,
		phase: 'peak',
		reduceMotion: !!o.reduce,
		section: 'ShamePopup'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('[data-demo=settle]').waitFor();
}
const popup = (page: Page) => page.getByRole('alertdialog');
const pick = (page: Page) => popup(page).getByRole('button', { name: en.shame.pick });
const fine = (page: Page) => popup(page).getByRole('button', { name: en.shame.fine });

test('G-06-AT-16: built in: the alertdialog is named by its headline, described by the body with the title in <i>, and gags', async ({
	page
}) => {
	await open(page);
	await page.locator('[data-demo=add-builtin]').click();
	await expect(popup(page)).toHaveCount(1);
	await expect(popup(page)).toHaveAccessibleName(en.shame.builtin.headline);
	await expect(popup(page)).toHaveAccessibleDescription(en.shame.body('Sweet Caroline'));
	await expect(popup(page).locator('i')).toHaveText('Sweet Caroline');
	const gag = popup(page).getByText(en.shame.builtin.gag);
	await expect(gag).toBeVisible();
	expect(await gag.evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain('line-through');
});

test('G-06-AT-17: custom: a pool line and no gag; the next opening shows another line, kept in sessionStorage', async ({
	page
}) => {
	await open(page);
	const names: string[] = [];
	for (let i = 0; i < 2; i++) {
		await page.locator('[data-demo=add-custom]').click();
		const name = (await popup(page).getAttribute('aria-labelledby'))!;
		const headline = (await page.locator(`[id="${name}"]`).textContent())!.trim();
		expect(DEFAULT_SHAME_PHRASES as readonly string[]).toContain(headline);
		await expect(popup(page).getByText(en.shame.builtin.gag)).toHaveCount(0);
		expect(await page.evaluate(() => sessionStorage.getItem('enc.shame.last'))).toBe(headline);
		names.push(headline);
		await fine(page).click();
		await expect(popup(page)).toHaveCount(0);
	}
	expect(names[1]).not.toBe(names[0]);
});

test('G-06-AT-19: Pick something else empties the search and focuses it; Fine..., Esc and the scrim close it too', async ({
	page
}) => {
	await open(page);
	const field = page.locator('[data-demo=search]');
	await page.locator('[data-demo=settle]').click();
	await pick(page).click();
	await expect(popup(page)).toHaveCount(0);
	await expect(field).toHaveValue('');
	await expect(field).toBeFocused();
	for (const close of ['fine', 'esc', 'scrim'] as const) {
		const add = page.locator('[data-demo=add-builtin]');
		await add.focus();
		await page.keyboard.press('Enter');
		await expect(pick(page)).toBeFocused();
		if (close === 'fine') await fine(page).click();
		else if (close === 'esc') await page.keyboard.press('Escape');
		else
			// bits-ui arms its outside-press listener a timer tick after the dialog opens, after focus lands, so a
			// click on a slow runner can beat it; tap again until the scrim takes it.
			await expect(async () => {
				await page.mouse.click(4, 4);
				await expect(popup(page)).toHaveCount(0, { timeout: 1000 });
			}).toPass({ timeout: 5_000 });
		await expect(popup(page), close).toHaveCount(0);
		await expect(add, `${close}: focus goes back to the Add`).toBeFocused();
	}
});

test('G-06-AT-22: alertdialog, aria-modal, labelled and described; Tab and Shift+Tab stay inside; axe at p320 t130', async ({
	page
}) => {
	await open(page, { size: 'p320', text: 130 });
	await page.locator('[data-demo=add-builtin]').click();
	await expect(popup(page)).toHaveAttribute('aria-modal', 'true');
	await expect(pick(page)).toBeFocused();
	for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
		await page.keyboard.press(key);
		expect(await popup(page).evaluate((d) => d.contains(document.activeElement)), key).toBe(true);
	}
	await expect(fine(page)).toBeInViewport();
	await fine(page).scrollIntoViewIfNeeded();
	await expect(pick(page)).toBeInViewport();
	const axe = await new AxeBuilder({ page }).include('[role=alertdialog]').withTags(WCAG_22_AA).analyze();
	expect(axe.violations.map((v) => v.id)).toEqual([]);
});

test('G-06-AT-23: centred, at most 320 wide at p390, a scrim with no backdrop-filter', async ({ page }) => {
	await open(page);
	await page.locator('[data-demo=add-builtin]').click();
	const box = (await popup(page).boundingBox())!;
	expect(box.width).toBeLessThanOrEqual(320);
	expect(Math.abs(box.x + box.width / 2 - SIZES.p390.width / 2)).toBeLessThanOrEqual(1);
	expect(Math.abs(box.y + box.height / 2 - SIZES.p390.height / 2)).toBeLessThanOrEqual(1);
	const scrim = page.locator('[data-slot=dialog-overlay]');
	expect(await scrim.evaluate((el) => getComputedStyle(el).backdropFilter)).toBe('none');
});

test('G-06-AT-24: the entrance is ≤ 400 ms from scale(0.96); reduced motion is one opacity fade with no transform', async ({
	page
}) => {
	for (const reduce of [false, true]) {
		await open(page, { reduce });
		await page.locator('[data-demo=add-builtin]').click();
		await popup(page).waitFor();
		const anims = await popup(page).evaluate((el) =>
			el.getAnimations().map((a) => {
				const effect = a.effect as KeyframeEffect;
				return {
					ms: Number(effect.getComputedTiming().duration),
					props: effect
						.getKeyframes()
						.flatMap((k) =>
							Object.keys(k).filter((p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p))
						),
					first: effect.getKeyframes()[0]
				};
			})
		);
		for (const a of anims) expect(a.ms, JSON.stringify(a)).toBeLessThanOrEqual(400);
		if (reduce) {
			expect(anims).toHaveLength(1);
			expect([...new Set(anims[0]!.props)]).toEqual(['opacity']);
		} else {
			const scale = anims.find((a) => a.props.includes('transform'));
			expect(String(scale?.first?.transform)).toBe('scale(0.96)');
		}
	}
});

for (const size of ['p320', 'p390'] as const)
	for (const text of [100, 130] as const)
		test(`quality(page) with the popup open at ${size}, text ${text} %`, async ({ page }) => {
			await open(page, { size, text });
			await watchQuality(page);
			await page.locator('[data-demo=add-builtin]').click();
			await popup(page).waitFor();
			// Past the 360 ms entrance, so the frame shows it held.
			await page.waitForTimeout(500);
			const failures = await quality(page, { skip: ['focus'] as const });
			expect(failures, formatFailures(failures)).toEqual([]);
			if (SHOTS) await page.screenshot({ path: join(SHOTS, `shame-${size}-t${text}.png`) });
		});
