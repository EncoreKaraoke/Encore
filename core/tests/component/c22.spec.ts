// C-22 Take host on the gallery (C-22 §3-§10, D-02, D-40): every view at 320, 390, 768 and 1280, 100 % and 130 %,
// under quality(page) and axe; the primary in view at 320 and 130 %; the keyboard path; offline; a 409; the toast with
// Undo; and reduced motion. The route tests (AT-03, AT-05's second phone) are probe/host-take-become.spec.ts.
// shortcut: AT-04's parity waits for the parity harness to join a phone.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { frameQuery } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const VIEWS = ['none', 'other', 'other-open', 'you'];
const SIZES = {
	p320: { width: 320, height: 640, frame: 'phone' },
	p390: { width: 390, height: 844, frame: 'phone' },
	t768: { width: 768, height: 1024, frame: 'phone' },
	w1280: { width: 1280, height: 800, frame: 'wide' }
} as const;
type Size = keyof typeof SIZES;
const k = en.host.take;

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=TakeHostSheet', '[data-c22]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

async function openC22(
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
		section: 'TakeHostSheet'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}${o.state ? `&c22=${o.state}` : ''}`, {
		waitUntil: 'networkidle'
	});
	await page.locator('[data-c22]').waitFor();
	if (o.state) await expect(sheet(page)).toBeVisible();
}

const sheet = (page: Page) => page.locator('[data-region="take-host"]');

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
		test(`C-22-AT-02: every view passes quality and axe at ${size}, text ${text}`, async ({ page }) => {
			test.setTimeout(180_000);
			const found: string[] = [];
			for (const state of VIEWS) {
				await openC22(page, { size, text, state });
				// The focus walk reaches every stop (#2203), so it runs once per size, at text 100.
				const walk = text === 100 && state === 'none';
				for (const f of await check(page, SIZES[size].frame, walk)) found.push(`${state}: ${f}`);
			}
			expect(found, found.join('\n')).toEqual([]);
		});

test('C-22-AT-01: at 320 and 130 % text, Take host is in the viewport with the sheet open', async ({ page }) => {
	await openC22(page, { size: 'p320', text: 130, state: 'none' });
	await expect(sheet(page).getByRole('button', { name: k.yes })).toBeInViewport({ ratio: 1 });
});

test('C-22 §3, §5: each view says what C-22 says', async ({ page }) => {
	await openC22(page, { state: 'none' });
	await expect(sheet(page).getByRole('heading', { name: k.title })).toBeVisible();
	// #4654: one sentence, the quiet-phone rule.
	await expect(sheet(page).locator('[data-region="take-host-body"]')).toHaveText(k.quietLift(5));
	await openC22(page, { state: 'other' });
	await expect(sheet(page).getByRole('heading', { name: k.otherTitle('Alex') })).toBeVisible();
	await expect(sheet(page)).toContainText(k.locked('Alex', 1));
	await expect(sheet(page).getByRole('button', { name: en.host.ask('Alex') })).toBeVisible();
	await openC22(page, { state: 'other-open' });
	await expect(sheet(page)).toContainText(k.nothingLocked);
	await openC22(page, { state: 'you' });
	await expect(sheet(page)).toContainText(k.youBody('22:35'));
	await expect(sheet(page).getByRole('button', { name: k.openControls })).toBeVisible();
});

test('C-22-AT-07: opener Enter puts focus on the title; Tab goes ×, Take host, Not now; Esc closes to the opener', async ({
	page
}) => {
	await openC22(page);
	const opener = page.locator('[data-open="none"]');
	await opener.focus();
	await page.keyboard.press('Enter');
	await expect(sheet(page).getByRole('heading', { name: k.title })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(sheet(page).getByRole('button', { name: en.state.close, exact: true })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(sheet(page).getByRole('button', { name: k.yes })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(sheet(page).getByRole('button', { name: en.state.notNow })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(sheet(page)).toHaveCount(0);
	await expect(opener).toBeFocused();
});

test('C-22-AT-08: offline, Take host is disabled and its description is the reconnecting line', async ({ page }) => {
	await openC22(page, { state: 'offline' });
	const take = sheet(page).getByRole('button', { name: k.yes });
	await expect(take).toBeDisabled();
	await expect(take).toHaveAccessibleDescription(en.state.conn.chip);
});

test('C-22-AT-06: losing to someone else re-renders the sheet as their view, with no toast', async ({ page }) => {
	await openC22(page, { state: 'taken' });
	await sheet(page).getByRole('button', { name: k.yes }).click();
	await expect(sheet(page).getByRole('heading', { name: k.otherTitle('Alex') })).toBeVisible();
	await expect(page.getByText(en.host.take.youTitle)).toHaveCount(0);
});

test('C-22-AT-05: Take host closes the sheet and toasts with Undo', async ({ page }) => {
	await openC22(page, { state: 'none' });
	await sheet(page).getByRole('button', { name: k.yes }).click();
	await expect(page.locator('[data-region="toast"]').getByText(en.host.take.youTitle)).toBeVisible({ timeout: 10_000 });
	await expect(page.getByRole('button', { name: /^Undo/ })).toBeVisible();
	await expect(sheet(page)).toHaveCount(0);
});

// The PR's frames: C22_SHOTS=<dir> writes them; any other run skips this.
test('frames: each view at 390 and 320', async ({ page }) => {
	const dir = process.env.C22_SHOTS;
	test.skip(!dir, 'C22_SHOTS not set');
	for (const size of ['p390', 'p320'] as const)
		for (const state of ['none', 'other', 'you']) {
			await openC22(page, { size, state });
			await page.waitForTimeout(500);
			await page.screenshot({ path: `${dir}/c22-${state}-${size.slice(1)}.png` });
		}
});

test('C-22-AT-09: reduced motion, no finite animation over 1 ms with the sheet open', async ({ page }) => {
	await openC22(page, { state: 'none', reduceMotion: true });
	const long = await page.evaluate(
		() =>
			document.getAnimations().filter((a) => {
				const t = a.effect?.getComputedTiming();
				return t && Number.isFinite(t.endTime as number) && (t.endTime as number) > 1;
			}).length
	);
	expect(long).toBe(0);
});
