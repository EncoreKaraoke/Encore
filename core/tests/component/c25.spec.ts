// C-25 Become host? on the gallery (C-25 §3-§10, D-02, D-40): the invite and expired views at 320, 390, 768 and 1280,
// 100 % and 130 %, under quality(page) and axe; both answers in view at 320 and 130 %; the copy, the answers' toasts,
// a 410 to the Expired view, × without answering, the keyboard path, offline, and reduced motion. The two-phone flows
// (AT-05, AT-06), AT-07's expiry (on the phone's clock), AT-08's reload and AT-09's held invite are
// probe/host-take-become.spec.ts. shortcut: AT-04's parity waits for the parity harness to join a phone.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { frameQuery } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const VIEWS = ['invite', 'nothing-locked', 'expired'];
const SIZES = {
	p320: { width: 320, height: 640, frame: 'phone' },
	p390: { width: 390, height: 844, frame: 'phone' },
	t768: { width: 768, height: 1024, frame: 'phone' },
	w1280: { width: 1280, height: 800, frame: 'wide' }
} as const;
type Size = keyof typeof SIZES;
const k = en.host.invite;

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=BecomeHostSheet', '[data-c25]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

async function openC25(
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
		section: 'BecomeHostSheet'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}${o.state ? `&c25=${o.state}` : ''}`, {
		waitUntil: 'networkidle'
	});
	await page.locator('[data-c25]').waitFor();
	if (o.state) await expect(sheet(page)).toBeVisible();
}

const sheet = (page: Page) => page.locator('[data-region="become-host"]');
/** The visible toast: the toaster's hidden live region carries the same words (#4704). */
const toast = (page: Page) => page.locator('[data-region="toast"]');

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
		test(`C-25-AT-02: the invite and expired views pass quality and axe at ${size}, text ${text}`, async ({ page }) => {
			test.setTimeout(180_000);
			const found: string[] = [];
			for (const state of VIEWS) {
				await openC25(page, { size, text, state });
				// The focus walk reaches every stop (#2203), so it runs once per size, at text 100.
				const walk = text === 100 && state === 'invite';
				for (const f of await check(page, SIZES[size].frame, walk)) found.push(`${state}: ${f}`);
			}
			expect(found, found.join('\n')).toEqual([]);
		});

test('C-25-AT-01: at 320 and 130 % text, Accept and No thanks are in the viewport', async ({ page }) => {
	await openC25(page, { size: 'p320', text: 130, state: 'invite' });
	await expect(sheet(page).getByRole('button', { name: k.accept })).toBeInViewport({ ratio: 1 });
	await expect(sheet(page).getByRole('button', { name: k.noThanks })).toBeInViewport({ ratio: 1 });
});

test('C-25 §3, §5: the invite, nothing locked, and expired say what C-25 says', async ({ page }) => {
	await openC25(page, { state: 'invite' });
	const s = sheet(page);
	await expect(s.getByRole('heading', { name: k.title })).toBeVisible();
	// Lean: the question is the dialog's description, not a line on the sheet.
	await expect(s).toHaveAttribute('aria-description', k.question('Alex'));
	await expect(s).not.toContainText(k.question('Alex'));
	await expect(s).toContainText(k.locked('Alex', 1));
	// Lean §3.6a.4: the time left is the kit's countdown chip.
	await expect(s.getByRole('timer')).toHaveAccessibleName(en.state.expiresIn('1:42'));
	await openC25(page, { state: 'nothing-locked' });
	await expect(sheet(page)).toContainText(en.host.take.nothingLocked);
	await openC25(page, { state: 'expired' });
	await expect(sheet(page).getByRole('heading', { name: k.expiredTitle })).toBeVisible();
	await expect(sheet(page)).not.toHaveAttribute('aria-description');
	await expect(sheet(page).getByRole('button', { name: en.state.ok })).toBeVisible();
});

test('C-25 §6: Accept toasts with Host controls; No thanks tells the host', async ({ page }) => {
	await openC25(page, { state: 'invite' });
	await sheet(page).getByRole('button', { name: k.accept }).click();
	await expect(toast(page).getByText(en.toast.host.youAreNow('Alex'))).toBeVisible({ timeout: 10_000 });
	await expect(page.getByRole('button', { name: en.host.ctl.title })).toBeVisible();
	await expect(sheet(page)).toHaveCount(0);
	await openC25(page, { state: 'invite' });
	await sheet(page).getByRole('button', { name: k.noThanks }).click();
	await expect(toast(page).getByText(en.toast.host.toldNo('Alex'))).toBeVisible({ timeout: 10_000 });
	await expect(sheet(page)).toHaveCount(0);
});

test('C-25 §5: an answer the server refuses as expired (410) shows the Expired view', async ({ page }) => {
	await openC25(page, { state: 'too-late' });
	await sheet(page).getByRole('button', { name: k.accept }).click();
	await expect(sheet(page).getByRole('heading', { name: k.expiredTitle })).toBeVisible();
	await sheet(page).getByRole('button', { name: en.state.ok }).click();
	await expect(sheet(page)).toHaveCount(0);
});

test('C-25-AT-10: focus on the title; Tab goes ×, Accept, No thanks; Esc closes without answering', async ({
	page
}) => {
	await openC25(page);
	const opener = page.locator('[data-open="invite"]');
	await opener.focus();
	await page.keyboard.press('Enter');
	await expect(sheet(page).getByRole('heading', { name: k.title })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(sheet(page).getByRole('button', { name: en.state.close, exact: true })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(sheet(page).getByRole('button', { name: k.accept })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(sheet(page).getByRole('button', { name: k.noThanks })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(sheet(page)).toHaveCount(0);
	// No answer: no toast.
	await expect(page.getByText(en.toast.host.toldNo('Alex'))).toHaveCount(0);
	await expect(opener).toBeFocused();
});

test('C-25-AT-11: offline, both answers are disabled and say why; reduced motion runs nothing', async ({ page }) => {
	await openC25(page, { state: 'offline' });
	const accept = sheet(page).getByRole('button', { name: k.accept });
	await expect(accept).toBeDisabled();
	await expect(accept).toHaveAccessibleDescription(en.state.conn.chip);
	const no = sheet(page).getByRole('button', { name: k.noThanks });
	await expect(no).toBeDisabled();
	await expect(no).toHaveAccessibleDescription(en.state.conn.chip);
	await openC25(page, { state: 'invite', reduceMotion: true });
	const long = await page.evaluate(
		() =>
			document.getAnimations().filter((a) => {
				const t = a.effect?.getComputedTiming();
				return t && Number.isFinite(t.endTime as number) && (t.endTime as number) > 1;
			}).length
	);
	expect(long).toBe(0);
});

// The PR's frames: C25_SHOTS=<dir> writes them; any other run skips this.
test('frames: the invite and expired at 390 and 320', async ({ page }) => {
	const dir = process.env.C25_SHOTS;
	test.skip(!dir, 'C25_SHOTS not set');
	for (const size of ['p390', 'p320'] as const)
		for (const state of ['invite', 'expired']) {
			await openC25(page, { size, state });
			await page.waitForTimeout(500);
			await page.screenshot({ path: `${dir}/c25-${state}-${size.slice(1)}.png` });
		}
});
