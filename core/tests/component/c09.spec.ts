// C-09 Add a screen on the gallery (C-09 §3-§10, D-13, D-14, D-41): every state at 320, 390, 768 and 1280, 100 % and
// 130 %, under quality(page) and axe; the plate and Done in view at 320 and 130 %; Copy link; a screen joining; the box
// problem and its ask; the keyboard path; and reduced motion. shortcut: the /room/screens/add route tests (AT-03,
// AT-04's parity, AT-08's lock) land with C-08 (#2058), which the sheet opens over.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { frameQuery } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const VIEWS = ['waiting', 'joined', 'join-bad', 'loading', 'failed', 'offline'];
const SIZES = {
	p320: { width: 320, height: 640, frame: 'phone' },
	p390: { width: 390, height: 844, frame: 'phone' },
	t768: { width: 768, height: 1024, frame: 'phone' },
	w1280: { width: 1280, height: 800, frame: 'wide' }
} as const;
type Size = keyof typeof SIZES;
const a = en.room.addScreen;

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=C-09', '[data-c09]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

async function openC09(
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
		section: 'C-09'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}${o.state ? `&c09=${o.state}` : ''}`, {
		waitUntil: 'networkidle'
	});
	await page.locator('[data-c09]').waitFor();
	if (o.state) await expect(sheet(page)).toBeVisible();
}

const sheet = (page: Page) => page.locator('[data-screen="C-09"]');
const plate = (page: Page) => sheet(page).locator('[data-region="qr"] .plate');

async function check(page: Page, surface: 'phone' | 'wide', walk: boolean): Promise<string[]> {
	// The box's address is data, not copy (the gallery spec allows it the same way).
	const q = await quality(page, {
		surface,
		encoreAllowed: ['encore.local'],
		...(walk ? {} : { skip: ['focus'] as const })
	});
	const axe = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
	return [
		...(q.length ? [formatFailures(q)] : []),
		...axe.violations.map((v) => `[axe ${v.id}] ${v.help}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
	];
}

for (const size of Object.keys(SIZES) as Size[])
	for (const text of [100, 130] as const)
		test(`C-09-AT-02: every state passes quality and axe at ${size}, text ${text}`, async ({ page }) => {
			test.setTimeout(180_000);
			const found: string[] = [];
			for (const state of VIEWS) {
				await openC09(page, { size, text, state });
				// The focus walk reaches every stop (#2203), so it runs once per size, at text 100.
				const walk = text === 100 && state === 'waiting';
				for (const f of await check(page, SIZES[size].frame, walk)) found.push(`${state}: ${f}`);
				// The squares stay ink on paper, whole: the plate is never cut by the sheet (C14, TV-18).
				if (await plate(page).count()) {
					const r = (await plate(page).boundingBox())!;
					expect(r.x, `${state}: plate inside the viewport`).toBeGreaterThanOrEqual(0);
					expect(r.x + r.width, `${state}: plate inside the viewport`).toBeLessThanOrEqual(SIZES[size].width);
				}
			}
			expect(found, found.join('\n')).toEqual([]);
		});

test('C-09-AT-01: at 320 and 130 % text, the QR plate and Done are both in view', async ({ page }) => {
	await openC09(page, { size: 'p320', text: 130, state: 'waiting' });
	await expect(plate(page)).toBeInViewport({ ratio: 1 });
	await expect(sheet(page).getByRole('button', { name: a.done })).toBeInViewport({ ratio: 1 });
});

test('C-09 §3, §8: waiting says what C-09 says', async ({ page }) => {
	await openC09(page, { state: 'waiting' });
	await expect(sheet(page).getByRole('heading', { name: a.title })).toBeVisible();
	await expect(sheet(page)).toContainText(a.intro);
	await expect(sheet(page)).toContainText(a.caption);
	await expect(sheet(page)).toContainText('TV-2');
	await expect(sheet(page)).toContainText('encore.local/PINE42/tv');
	await expect(sheet(page)).toContainText(a.waiting);
	await expect(sheet(page).getByRole('button', { name: en.qr.copy })).toBeVisible();
});

test('C-09-AT-05: Copy link puts the URL on the clipboard and reads "Link copied" for 2 s', async ({ page }) => {
	await openC09(page, { state: 'waiting' });
	await sheet(page).getByRole('button', { name: en.qr.copy }).click();
	await expect(page.locator('[data-copied-text]')).toHaveAttribute('data-copied-text', 'http://encore.local/PINE42/tv');
	const copied = sheet(page).getByRole('button', { name: en.qr.copied });
	await expect(copied).toBeVisible();
	await page.waitForTimeout(1500);
	await expect(copied).toBeVisible();
	await expect(sheet(page).getByRole('button', { name: en.qr.copy })).toBeVisible({ timeout: 1500 });
});

test('C-09-AT-06: a screen that joins turns the plate green: "Added", "Kitchen tablet is on", what next', async ({
	page
}) => {
	await openC09(page, { state: 'joins' });
	await expect(sheet(page)).toContainText(a.waiting);
	await expect(sheet(page)).toContainText(a.on('Kitchen tablet'), { timeout: 5000 });
	await expect(plate(page)).toContainText(en.qr.added);
	await expect(sheet(page)).toContainText(a.next.lead + a.next.link + a.next.end);
	await expect(sheet(page)).not.toContainText(a.waiting);
	// "Screens" is a control: it goes to C-08 in the sheet's place.
	const screens = sheet(page).getByRole('link', { name: a.next.link });
	await expect(screens).toHaveAttribute('href', '/room/screens');
	await screens.click();
	await expect(page.locator('[data-screens-taps]')).toHaveAttribute('data-screens-taps', '1');
	await expect(sheet(page)).toHaveCount(0);
	// A screen nobody has named yet.
	await openC09(page, { state: 'unnamed' });
	await expect(sheet(page)).toContainText(a.on(a.unnamed));
});

test('C-09-AT-07: with join not ready, the error plate and "Ask Ruth" show, and tapping it asks', async ({ page }) => {
	await openC09(page, { state: 'join-bad' });
	await expect(sheet(page).locator('[data-box-problem]')).toContainText(en.room.check.join.not);
	await sheet(page)
		.getByRole('button', { name: a.ask('Ruth') })
		.click();
	await expect(page.locator('[data-asked]')).toHaveAttribute('data-asked', '1');
});

test('C-09 §5: a failed invite says so with Try again; offline says the reconnecting line', async ({ page }) => {
	await openC09(page, { state: 'failed' });
	await expect(sheet(page).locator('[data-invite-failed]')).toBeVisible();
	await expect(sheet(page).getByRole('button', { name: en.state.tryAgain })).toBeVisible();
	await openC09(page, { state: 'offline' });
	await expect(sheet(page)).toContainText(en.state.offlineLine);
	await expect(sheet(page).getByRole('button', { name: en.qr.copy })).toBeEnabled();
});

test('C-09-AT-09: Tab goes title, ×, Copy link, Done inside the sheet; Esc closes to the opener', async ({ page }) => {
	await openC09(page);
	const opener = page.locator('[data-open="waiting"]');
	await opener.focus();
	await page.keyboard.press('Enter');
	await expect(sheet(page).getByRole('heading', { name: a.title })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(sheet(page).getByRole('button', { name: en.state.close })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(sheet(page).getByRole('button', { name: en.qr.copy })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(sheet(page).getByRole('button', { name: a.done })).toBeFocused();
	// Trapped: the next Tab comes back round inside the sheet.
	await page.keyboard.press('Tab');
	expect(await sheet(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
	await page.keyboard.press('Escape');
	await expect(sheet(page)).toHaveCount(0);
	await expect(opener).toBeFocused();
});

// The PR's frames: C09_SHOTS=<dir> writes them; any other run skips this.
test('frames: waiting, joined and the box problem at 390; waiting at 320 130 % and 1280', async ({ page }) => {
	const dir = process.env.C09_SHOTS;
	test.skip(!dir, 'C09_SHOTS not set');
	const shots: [Size, 100 | 130, string][] = [
		['p390', 100, 'waiting'],
		['p390', 100, 'joined'],
		['p390', 100, 'join-bad'],
		['p320', 130, 'waiting'],
		['w1280', 100, 'waiting']
	];
	for (const [size, text, state] of shots) {
		await openC09(page, { size, text, state, reduceMotion: true });
		await page.screenshot({ path: `${dir}/c09-${state}-${size}-t${text}.png` });
	}
});

test('C-09-AT-10: with reduced motion the joined state shows with no running animation', async ({ page }) => {
	await openC09(page, { state: 'joins', reduceMotion: true });
	await expect(sheet(page)).toContainText(a.on('Kitchen tablet'), { timeout: 5000 });
	const running = await sheet(page).evaluate(
		(el) =>
			el
				.getAnimations({ subtree: true })
				.filter((x) => x.playState === 'running' && Number(x.effect?.getComputedTiming().duration) > 1).length
	);
	expect(running).toBe(0);
});
