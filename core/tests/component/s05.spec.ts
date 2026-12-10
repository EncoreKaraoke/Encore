// S-05 Toast with Undo on the C9 gallery: where the toast sits above the dock (§3), its size at 320 and 130 %,
// Escape giving focus back (§6), the guest's TV line at 130 % (R3-15), and reduced motion (§9).
import { test, expect, type Locator, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=C9', '[data-c9]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

const DOCK = 120;

async function open(page: Page, o: { width?: number; text?: 100 | 130; reduceMotion?: boolean } = {}) {
	await page.setViewportSize({ width: o.width ?? 390, height: o.width === 320 ? 640 : 844 });
	await page.emulateMedia({ reducedMotion: o.reduceMotion ? 'reduce' : 'no-preference' });
	const q = frameQuery({
		frame: 'phone',
		text: o.text ?? 100,
		phase: 'peak',
		reduceMotion: !!o.reduceMotion,
		section: 'C9'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('[data-c9]').waitFor();
	// The dock the Now bar publishes (C-NOW-02); the gallery has none of its own.
	await page.evaluate((h) => document.documentElement.style.setProperty('--dock-h', `${h}px`), DOCK);
}
const toastOf = (page: Page) => page.locator('[data-region="toast"]');

test('S-05-AT-09/AT-01: the toast sits just above the dock, across the gutters; at 320 and 130 % it stays ≤ 160 px', async ({
	page
}) => {
	await open(page);
	await page.locator('[data-open="toast-undo"]').click();
	const toast = toastOf(page);
	await expect(toast).toBeVisible();
	// Past the rise (320 ms): two reads in a row at the same place.
	let y = NaN;
	const still = async () => {
		const was = y;
		y = (await toast.boundingBox())!.y;
		return was === y;
	};
	await expect.poll(still, 'the toast settles').toBe(true);
	const box = (await toast.boundingBox())!;
	const gap = 844 - DOCK - (box.y + box.height);
	// space.xs above the dock: never on it, never far above it.
	expect(gap, 'gap between the toast and the dock').toBeGreaterThanOrEqual(0);
	expect(gap, 'gap between the toast and the dock').toBeLessThanOrEqual(16);
	expect(box.x, 'left gutter').toBeGreaterThan(0);
	expect(box.x + box.width, 'right gutter').toBeLessThan(390);

	await open(page, { width: 320, text: 130 });
	await page.locator('[data-open="toast-tv"]').click();
	await expect(toastOf(page)).toBeVisible();
	const small = (await toastOf(page).boundingBox())!;
	expect(small.height, 'toast height at 320, 130 %').toBeLessThanOrEqual(160);
	const undo = (await toastOf(page).getByRole('button', { name: en.toast.undo }).boundingBox())!;
	// 44 px, less sub-pixel rounding: at 130 % the box measures 43.99997 (as toast-lazy's floor allows).
	expect(undo.height, 'Undo target').toBeGreaterThanOrEqual(43.9);
});

test('#4480 (R2-26): a toast taller than the room above the open drawer starts at the room’s top, not off screen', async ({
	page
}) => {
	await open(page, { width: 320 });
	await page.locator('[data-open="toast-tv"]').click();
	const toast = toastOf(page);
	await expect(toast).toBeVisible();
	await page.waitForTimeout(400); // the rise (320 ms)
	const fits = (await toast.boundingBox())!;
	// The room EncToaster sets while the drawer is open (place.ts), here 40 px: shorter than this toast.
	await page.locator('.enc-toaster').evaluate((el: HTMLElement) => el.style.setProperty('--enc-toast-room', '40px'));
	await expect
		.poll(async () => (await toast.boundingBox())!.y, { message: 'dropped by its height less the room' })
		.toBeCloseTo(fits.y + fits.height - 40, 0);
	// A room it fits in moves nothing.
	await page.locator('.enc-toaster').evaluate((el: HTMLElement) => el.style.setProperty('--enc-toast-room', '400px'));
	await expect.poll(async () => (await toast.boundingBox())!.y).toBeCloseTo(fits.y, 0);
});

test('S-05-AT-07: Escape inside the toast closes it and gives focus back to where it was', async ({ page }) => {
	await open(page);
	const opener = page.locator('[data-open="toast-undo"]');
	await opener.click();
	const toast = toastOf(page);
	const undo = toast.getByRole('button', { name: en.toast.undo });
	await expect(undo).toBeVisible();
	await expect(opener).toBeFocused();
	for (let i = 0; i < 80 && !(await undo.evaluate((el) => el === document.activeElement)); i++)
		await page.keyboard.press('Tab');
	await expect(undo).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(toast).toHaveCount(0);
	// Focus went back to the control focused before Tab moved into the toast, not to the page's start.
	expect(await page.evaluate(() => document.activeElement?.closest('[data-sonner-toast]') ?? null)).toBeNull();
	expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
});

test('S-05-AT-06/AT-11: one toast at a time; a guest’s TV line shows at 100 % and drops at 130 %', async ({ page }) => {
	await open(page);
	await page.locator('[data-open="toast-undo"]').click();
	// The open toast can sit over the next trigger, so it is pressed from the keyboard.
	await page.locator('[data-open="toast-tv"]').press('Enter');
	await expect(toastOf(page)).toHaveCount(1);
	const line = en.toast.onTv(en.notice.skip({ by: 'Sam' }));
	await expect(toastOf(page).getByText(line)).toBeVisible();

	await open(page, { text: 130 });
	await page.locator('[data-open="toast-tv"]').click();
	await expect(toastOf(page)).toBeVisible();
	await expect(toastOf(page).getByText(line)).toBeHidden();
});

test('#5289 follow-up: a host’s toast with an icon and a TV line keeps a long name whole at 320 and 130 %', async ({
	page
}) => {
	await open(page, { width: 320, text: 130 });
	await page.locator('[data-open="toast-host"]').click();
	const toast = toastOf(page);
	await expect(toast).toBeVisible();
	// The host keeps the TV line at 130 % (R3-15); the gallery's phone is a guest, so it is marked the host's here.
	await toast.evaluate((el) => el.setAttribute('data-host', ''));
	await expect(toast.locator('.tv')).toBeVisible();
	const broken = await toast.evaluate((root) => {
		const out: string[] = [];
		const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let n = walk.nextNode(); n; n = walk.nextNode())
			for (const m of n.textContent!.matchAll(/\S{2,}/g)) {
				const word = document.createRange();
				word.setStart(n, m.index!);
				word.setEnd(n, m.index! + m[0].length);
				if (new Set([...word.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size > 1)
					out.push(m[0]);
			}
		return out;
	});
	expect(broken, 'words broken over two lines').toEqual([]);
	// The message and Undo don't fit side by side, so Undo drops under it.
	const msg = (await toast.locator('.msg').boundingBox())!;
	const undo = (await toast.getByRole('button', { name: en.toast.undo }).boundingBox())!;
	expect(undo.y).toBeGreaterThanOrEqual(msg.y + msg.height - 1);
});

/** The live regions above the toast's text, nearest first. */
const liveAbove = (toast: Locator) =>
	toast.evaluate((el) => {
		const out: string[] = [];
		for (let e: Element | null = el; e; e = e.parentElement)
			if (e.matches('[aria-live],[role=status],[role=alert],[role=log]'))
				out.push(`${e.tagName.toLowerCase()}:${e.getAttribute('aria-live') ?? e.getAttribute('role')}`);
		return out;
	});

test('#4686, #4704 review: the two live regions are in the page before any toast, and only their text changes', async ({
	page
}) => {
	await open(page);
	// Before any toast: both regions are there and empty, each marked so a remount would show.
	const polite = page.locator('[data-region="toast-live"]');
	const assertive = page.locator('[data-region="toast-alert"]');
	await expect(polite).toHaveAttribute('aria-live', 'polite');
	await expect(assertive).toHaveAttribute('aria-live', 'assertive');
	for (const r of [polite, assertive]) {
		await expect(r).toHaveText('');
		await r.evaluate((el) => void ((el as HTMLElement).dataset.since = 'boot'));
	}
	await page.locator('[data-open="toast-undo"]').click();
	await expect(toastOf(page)).toBeVisible();
	// Its sentence as written; the toast draws a "·" line's dots in CSS, so both are compared without them.
	const flat = async (l: Locator) => (await l.textContent())!.replace(/[·\s]/g, '');
	await expect.poll(() => flat(polite)).toBe(await flat(toastOf(page).locator('.text')));
	await expect(assertive).toHaveText('');
	// The toast on screen is no live region: sonner's list and item are quietened.
	expect(await liveAbove(toastOf(page))).toEqual([]);
	// A failure is read from the assertive one (the toast it replaces may still be leaving).
	await page.locator('[data-open="toast-fail"]').click();
	const fail = page.locator('[data-region="toast"][data-kind="fail"]');
	await expect(fail).toBeVisible();
	await expect.poll(() => flat(assertive)).toBe(await flat(fail.locator('.text')));
	await expect(polite).toHaveText('');
	expect(await liveAbove(fail)).toEqual([]);
	// The same two elements throughout: never remounted with their text.
	for (const r of [polite, assertive]) await expect(r).toHaveAttribute('data-since', 'boot');
});

test('#4704 review: a toast is no Tab stop; its Undo is', async ({ page }) => {
	await open(page);
	await page.locator('[data-open="toast-info"]').click();
	await expect(toastOf(page)).toBeVisible();
	await expect(page.locator('[data-sonner-toast]').first()).toHaveAttribute('tabindex', '-1');
	await page.locator('[data-open="toast-undo"]').click();
	const undo = toastOf(page).getByRole('button').first();
	await expect(undo).toBeVisible();
	for (const li of await page.locator('[data-sonner-toast]').all()) await expect(li).toHaveAttribute('tabindex', '-1');
	// From the page's last stop, Tab reaches the Undo and never the toast around it.
	const seen: string[] = [];
	for (let i = 0; i < 40 && !(await undo.evaluate((b) => b === document.activeElement)); i++) {
		await page.keyboard.press('Tab');
		seen.push(await page.evaluate(() => (document.activeElement?.hasAttribute('data-sonner-toast') ? 'toast' : '')));
	}
	await expect(undo).toBeFocused();
	expect(seen).not.toContain('toast');
});

test('S-05-AT-08: with reduced motion the toast appears with no animation', async ({ page }) => {
	await open(page, { reduceMotion: true });
	await page.locator('[data-open="toast-undo"]').click();
	await expect(toastOf(page)).toBeVisible();
	const running = await page.evaluate(
		() =>
			document
				.querySelector('[data-region="toast"]')!
				.closest('[data-sonner-toast]')!
				.getAnimations({ subtree: true })
				.filter((a) => (a.effect?.getComputedTiming().duration as number) > 0).length
	);
	expect(running).toBe(0);
});
