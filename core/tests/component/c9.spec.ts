// C9 on the gallery (02 C9, S-05, S-06; QA-08, QA-09): every sheet and confirm state at 390 and 1280, 100 % and 130 %,
// under quality(page) and axe; its keyboard path; touch drag-to-close; Confirm's working state; and the toast's Undo.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { PHASES, frameQuery, type FrameParams } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';
import { splitDots } from '$lib/copy/sep';
import { expectOfflineTap } from '../playwright/world/toast';

/** The toast's line is a DotLine (DL-BLD-78, #4111): its dots are `::before`s with empty alt text, so its text is the
 *  items run together. */
const couldntSave = splitDots(en.state.couldntSave).join('');

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHEETS = ['sheet-auto', 'sheet-half', 'sheet-tall', 'sheet-back', 'sheet-art', 'sheet-long'].concat([
	'sheet-loading',
	'sheet-error'
]);
const CONFIRMS = ['leave', 'logout', 'delhist', 'delpl', 'endsong', 'endnight', 'endnight-empty', 'delcrate']
	.concat(['rmperson', 'rmguest'])
	.concat(['signout', 'stophost', 'working', 'failed', 'offline'])
	.map((k) => `confirm-${k}`);
const SIZES = { phone: { width: 390, height: 844 }, wide: { width: 1280, height: 800 } } as const;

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
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

async function openC9(page: Page, p: Partial<FrameParams> & { state?: string } = {}): Promise<void> {
	const frame = p.frame ?? 'phone';
	await page.setViewportSize(SIZES[frame === 'wide' ? 'wide' : 'phone']);
	await page.emulateMedia({ reducedMotion: p.reduceMotion ? 'reduce' : 'no-preference' });
	await watchQuality(page);
	const q = frameQuery({
		frame,
		text: p.text ?? 100,
		phase: p.phase ?? 'peak',
		reduceMotion: !!p.reduceMotion,
		section: 'C9'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}${p.state ? `&c9=${p.state}` : ''}`, {
		waitUntil: 'networkidle'
	});
	await page.locator('[data-c9]').waitFor();
}

const dialog = (page: Page) => page.locator('[role=dialog], [role=alertdialog]');

/** `walk`: the focus walk reaches every stop (#2203), so it runs once per frame size, at text 100, peak, motion on. */
async function check(page: Page, frame: 'phone' | 'wide', walk = false): Promise<string[]> {
	const q = await quality(page, { surface: frame, ...(walk ? {} : { skip: ['focus'] as const }) });
	const axe = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
	return [
		...(q.length ? [formatFailures(q)] : []),
		...axe.violations.map((v) => `[axe ${v.id}] ${v.help}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
	];
}

for (const frame of ['phone', 'wide'] as const)
	for (const text of [100, 130] as const)
		test(`QA-08, QA-09: every C9 sheet and confirm passes quality and axe at ${frame}, text ${text}`, async ({
			page
		}) => {
			test.setTimeout(300_000);
			const found: string[] = [];
			for (const state of [...SHEETS, ...CONFIRMS]) {
				await openC9(page, { frame, text, state });
				await expect(dialog(page), state).toBeVisible();
				for (const f of await check(page, frame, text === 100)) found.push(`${state}: ${f}`);
			}
			expect(found, found.join('\n')).toEqual([]);
		});

test('ENC-WIDE-003, C-SHT-03: every sheet and confirm is a centred dialog at 1280 and a bottom sheet at 390', async ({
	page
}) => {
	test.setTimeout(300_000);
	const off: string[] = [];
	for (const state of [...SHEETS, ...CONFIRMS]) {
		await openC9(page, { frame: 'wide', state });
		const d = dialog(page);
		await expect(d, state).toHaveAttribute('data-enc-sheet', 'wide');
		const box = (await d.boundingBox())!;
		const { width, height } = SIZES.wide;
		// Centred both ways (to the pixel, as the dialog sits on a translate), and 546 px: 1.4 phone columns.
		if (Math.abs(box.x + box.width / 2 - width / 2) > 1) off.push(`${state}: not centred across (${box.x})`);
		if (Math.abs(box.y + box.height / 2 - height / 2) > 1) off.push(`${state}: not centred down (${box.y})`);
		if (Math.abs(box.width - 546) > 1) off.push(`${state}: ${box.width} px wide`);
		if (state.startsWith('confirm-')) await expect(d, state).toHaveAttribute('role', 'alertdialog');
		await expect(d.locator('.grab'), `${state}: no drag handle`).toHaveCount(0);

		await openC9(page, { frame: 'phone', state });
		await expect(dialog(page), state).not.toHaveAttribute('data-enc-sheet', 'wide');
		const sheet = (await dialog(page).boundingBox())!;
		if (Math.abs(sheet.y + sheet.height - SIZES.phone.height) > 1) off.push(`${state}: phone sheet off the bottom`);
		if (Math.abs(sheet.width - SIZES.phone.width) > 1) off.push(`${state}: phone sheet ${sheet.width} px wide`);
	}
	expect(off, off.join('\n')).toEqual([]);
});

test('ENC-WIDE-003, C-TST-01: at 1024 and wider the toast sits bottom-left; on a phone it is centred', async ({
	page
}) => {
	// Reduced motion, so the box is measured where the toast rests, not on its way in.
	for (const width of [1024, 1280]) {
		await openC9(page, { frame: 'wide', reduceMotion: true });
		await page.setViewportSize({ width, height: 800 });
		await page.locator('[data-open="toast-undo"]').click();
		const toast = page.locator('[data-region="toast"]');
		await expect(toast).toBeVisible();
		const box = (await toast.boundingBox())!;
		// The gallery has no rail, so the column is the window less any scrollbar: the toast starts at the page
		// content's lead, `max(xl, (column − content) / 2)`, and is 1.3 phones wide at most (#3428).
		const want = await page.evaluate(() => {
			const probe = document.body.appendChild(document.createElement('div'));
			probe.style.cssText =
				'position: fixed; left: max(var(--enc-space-xl), (100% - var(--enc-size-content)) / 2); ' +
				'width: calc(var(--enc-size-phone) * 1.3)';
			const r = probe.getBoundingClientRect();
			probe.remove();
			return { x: r.x, width: r.width };
		});
		expect(Math.abs(box.x - want.x), `left at ${width}`).toBeLessThanOrEqual(1);
		// At 1024 and wider `min(column − 2·sm, 1.3 phones)` is the 1.3 phones, so a toast sized to its words fails.
		expect(Math.abs(box.width - want.width), `width at ${width}`).toBeLessThanOrEqual(1);
		expect(800 - (box.y + box.height), `near the bottom at ${width}`).toBeLessThan(48);
	}
	await openC9(page, { reduceMotion: true });
	await page.locator('[data-open="toast-undo"]').click();
	await expect(page.locator('[data-region="toast"]')).toBeVisible();
	const phone = (await page.locator('[data-region="toast"]').boundingBox())!;
	expect(Math.abs(phone.x + phone.width / 2 - SIZES.phone.width / 2)).toBeLessThanOrEqual(1);
});

test('QA-08: the leave confirm passes in every phase with reduced motion on and off', async ({ page }) => {
	const found: string[] = [];
	for (const phase of PHASES)
		for (const reduceMotion of [false, true]) {
			await openC9(page, { phase, reduceMotion, state: 'confirm-leave' });
			for (const f of await check(page, 'phone')) found.push(`${phase} ${reduceMotion}: ${f}`);
		}
	expect(found, found.join('\n')).toEqual([]);
});

test('C-SHT-02, S-06-AT-06/08: the sheet focuses its title, traps focus, and returns it to the opener', async ({
	page
}) => {
	await openC9(page);
	const opener = page.locator('[data-open="confirm-leave"]');
	await opener.click();
	const d = dialog(page);
	await expect(d).toHaveAttribute('role', 'alertdialog');
	const title = d.getByRole('heading', { level: 2 });
	await expect(title).toBeFocused();
	await expect(title).toHaveText(en.confirm.leave.title);
	expect(await d.getAttribute('aria-labelledby')).toBe(await title.getAttribute('id'));
	const describedBy = (await d.getAttribute('aria-describedby'))!;
	await expect(page.locator(`[id="${describedBy}"]`)).toHaveText(en.confirm.leave.body);
	// Enter on the heading confirms nothing.
	await page.keyboard.press('Enter');
	await expect(d).toBeVisible();
	const order: string[] = [];
	for (let i = 0; i < 5; i++) {
		await page.keyboard.press('Tab');
		order.push(
			await page.evaluate(
				() => (document.activeElement as HTMLElement).innerText || document.activeElement!.getAttribute('aria-label')!
			)
		);
	}
	expect(order).toEqual([en.state.close, en.confirm.leave.yes, en.state.cancel, en.state.close, en.confirm.leave.yes]);
	await page.keyboard.press('Escape');
	await expect(d).toHaveCount(0);
	await expect(opener).toBeFocused();
});

test('C-SHT-04: a touch drag past half the sheet closes it; a mouse drag does not', async ({ page }) => {
	await openC9(page, { state: 'sheet-half' });
	const d = dialog(page);
	await expect(d).toBeVisible();
	const grab = d.locator('.grab');
	// A slow drag, 30 steps 30 ms apart: synthetic events take their timeStamp from the clock, so the pacing is real.
	const drag = (pointerType: string, dy: number) =>
		grab.evaluate(
			async (el, [type, dist]) => {
				const r = el.getBoundingClientRect();
				const at = (name: string, y: number) =>
					el.dispatchEvent(
						new PointerEvent(name, { pointerId: 7, pointerType: type as string, clientY: y, bubbles: true })
					);
				const y0 = r.top + r.height / 2;
				at('pointerdown', y0);
				for (let i = 1; i <= 30; i++) {
					await new Promise((done) => setTimeout(done, 30));
					at('pointermove', y0 + ((dist as number) * i) / 30);
				}
				at('pointerup', y0 + (dist as number));
			},
			[pointerType, dy] as const
		);
	const height = (await d.boundingBox())!.height;
	await drag('mouse', height);
	await expect(d).toBeVisible();
	await drag('touch', height * 0.3);
	await expect(d).toBeVisible();
	await drag('touch', height * 0.6);
	await expect(d).toHaveCount(0);
});

test('S-06 §5: a working confirm blocks Cancel, × and Escape; a failure shows the plate and re-enables confirm', async ({
	page
}) => {
	await openC9(page, { state: 'confirm-working' });
	const d = dialog(page);
	await d.locator('[data-confirm]').click();
	// aria-disabled, not disabled: C-BTN-02 gives every disabled Button a visible reason, and working has none.
	await expect(d.locator('[data-cancel]')).toHaveAttribute('aria-disabled', 'true');
	// The working button shows its loading state, not the dashed inert look (#2296 review); a second tap is dropped.
	await expect(d.locator('[data-confirm]')).toHaveAttribute('aria-busy', 'true');
	await expect(d.locator('[data-confirm]')).toHaveAttribute('aria-disabled', 'false');
	await d.locator('[data-confirm]').click();
	await expect(d).toBeVisible();
	await expect(d.getByRole('button', { name: en.state.close, exact: true })).toBeDisabled();
	// Playwright waits on aria-disabled; force the tap to show it does nothing.
	await d.locator('[data-cancel]').click({ force: true });
	await page.keyboard.press('Escape');
	await expect(d).toBeVisible();

	await openC9(page, { state: 'confirm-failed' });
	await dialog(page).locator('[data-confirm]').click();
	await expect(dialog(page).getByRole('alert')).toHaveText(en.state.couldntSave);
	await expect(dialog(page).locator('[data-confirm]')).toHaveAttribute('aria-disabled', 'false');
});

test('AR-34, S-06 §5 (#2390): Back while a confirm is working stays on the page and closes nothing', async ({
	page
}) => {
	await openC9(page);
	// An entry of the app's own under the page, so Back is the app's: a link SvelteKit routes, to the same frame.
	await page.evaluate(() => {
		const a = document.createElement('a');
		a.href = `${location.pathname}${location.search}&back=1`;
		a.dataset.testBack = '';
		a.textContent = 'next';
		document.body.append(a);
	});
	await page.locator('[data-test-back]').click();
	await expect(page).toHaveURL(/back=1/);
	const url = page.url();

	await page.locator('[data-open="confirm-working"]').click();
	const d = dialog(page);
	await d.locator('[data-confirm]').click();
	await expect(d.locator('[data-confirm]')).toHaveAttribute('aria-busy', 'true');
	await page.goBack();
	await expect(d).toBeVisible();
	await expect(d.locator('[data-confirm]')).toHaveAttribute('aria-busy', 'true');
	expect(page.url()).toBe(url);
});

test('S-06 §1: the end-the-night confirm stacks confirm, alt, Cancel in view at 320 × 640, 130 %', async ({ page }) => {
	await openC9(page, { text: 130, state: 'confirm-endnight' });
	await page.setViewportSize({ width: 320, height: 640 });
	for (const sel of ['[data-confirm]', '[data-alt]', '[data-cancel]'])
		await expect(dialog(page).locator(sel)).toBeInViewport({ ratio: 1 });
});

for (const [width, height] of [
	[390, 844],
	[320, 640]
] as const)
	for (const text of [100, 130] as const)
		test(`S-06 §5, S-01 §6 (#5130, #5225): offline, a tap toasts above the sheet and Cancel still closes, ${width}, text ${text}`, async ({
			page
		}) => {
			await openC9(page, { text, reduceMotion: true, state: 'confirm-offline' });
			await page.setViewportSize({ width, height });
			const d = dialog(page);
			await expectOfflineTap(page, d.locator('[data-confirm]'));
			await expect(d.locator('[data-alt]')).toHaveAttribute('aria-disabled', 'true');
			// The banner says why: no "Changes wait" line on the sheet (#5153).
			await expect(d.getByText(en.state.conn.wait)).toHaveCount(0);
			await d.locator('[data-alt]').click({ force: true });
			await expect(page.locator('[data-ops]')).toHaveText('0');
			// #5225: the tap toast sits above the sheet's top edge, clear of its footer, so Cancel takes a pointer tap.
			const shown = page.locator('[data-sonner-toast][data-front="true"]');
			await expect(shown).toBeVisible();
			const [toastBox, sheetBox] = await Promise.all([shown.boundingBox(), d.boundingBox()]);
			expect(toastBox!.y + toastBox!.height, 'the toast ends above the sheet').toBeLessThanOrEqual(sheetBox!.y);
			await d.locator('[data-cancel]').click();
			await expect(d).toHaveCount(0);
		});

test('S-06-AT-05: a locked reject closes the confirm and opens C-24', async ({ page }) => {
	await openC9(page, { state: 'confirm-locked' });
	await dialog(page).locator('[data-confirm]').click();
	await expect(dialog(page)).toHaveCount(0);
	await expect(page.locator('[data-c24-opened]')).toBeAttached();
});

test('S-06-AT-09: a double tap on confirm sends one op', async ({ page }) => {
	await openC9(page, { state: 'confirm-working' });
	await dialog(page).locator('[data-confirm]').dblclick();
	await expect(dialog(page).locator('[data-confirm]')).toHaveAttribute('aria-busy', 'true');
	await expect(page.locator('[data-ops]')).toHaveText('1');
});

test('C-TST-01/02, S-05-AT-07: Undo is reachable by keyboard, the toast holds 5 s, and Enter undoes', async ({
	page
}) => {
	await openC9(page);
	// The hold is timed in the page, from the toast's own first frame: the toaster chunk loads on the first toast
	// (#2303), and an assertion that notices the toast late on its backed-off poll must not shorten the window.
	await page.evaluate(() => {
		const w = window as unknown as { __toast: { shown?: number; gone?: number } };
		w.__toast = {};
		new MutationObserver(() => {
			const on = !!document.querySelector('[data-region="toast"]');
			if (on && w.__toast.shown === undefined) w.__toast.shown = performance.now();
			if (!on && w.__toast.shown !== undefined && w.__toast.gone === undefined) w.__toast.gone = performance.now();
		}).observe(document.body, { childList: true, subtree: true });
	});
	const opener = page.locator('[data-open="toast-undo"]');
	// From the keyboard: a pointer left over the toast would hold it (sonner pauses on hover).
	await opener.press('Enter');
	const toast = page.locator('[data-region="toast"]');
	await expect(toast).toContainText(en.toast.mineRemoved('Valerie'));
	await expect(opener).toBeFocused(); // a toast never takes focus
	await expect(toast).toHaveCount(0, { timeout: 10_000 });
	const { shown, gone } = await page.evaluate(
		() => (window as unknown as { __toast: { shown: number; gone: number } }).__toast
	);
	// 5 s on screen, plus sonner's exit before the node leaves the DOM.
	expect(gone - shown, 'how long the toast stayed').toBeGreaterThanOrEqual(5_000);
	expect(gone - shown, 'how long the toast stayed').toBeLessThan(6_000);

	await opener.press('Enter');
	await expect(toast).toBeVisible();
	const undo = toast.getByRole('button', { name: en.toast.undo });
	for (let i = 0; i < 80 && !(await undo.evaluate((el) => el === document.activeElement)); i++)
		await page.keyboard.press('Tab');
	await expect(undo).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(toast).toHaveCount(0);
});

test('S-05 §5: a stale Undo turns into Too late for 2.5 s; one toast at a time; a failure is an alert', async ({
	page
}) => {
	await openC9(page);
	await page.locator('[data-open="toast-late"]').click();
	const toast = page.locator('[data-region="toast"]');
	await toast.getByRole('button', { name: en.toast.undo }).click();
	// Off the toast: hovering pauses its hold (S-05 §5).
	await page.mouse.move(0, 0);
	await expect(toast).toHaveText(en.toast.tooLate(en.toast.why.songChanged));
	await expect(toast.getByRole('button')).toHaveCount(0);
	await page.waitForTimeout(3_000);
	await expect(toast).toHaveCount(0);

	await page.locator('[data-open="toast-info"]').click();
	await page.locator('[data-open="toast-fail"]').click();
	await expect(toast).toHaveCount(1);
	// Read at once: from the toaster's assertive region, there from boot (#4704 review).
	await expect(page.locator('[data-region="toast-alert"]')).toContainText(en.state.couldntSave);
	await expect(toast).toContainText(couldntSave);
});

test("S-05 §5 (#2296 review): an Undo whose send throws keeps the toast, says Couldn't save, and Undo works again", async ({
	page
}) => {
	await openC9(page);
	await page.locator('[data-open="toast-throws"]').click();
	const toast = page.locator('[data-region="toast"]');
	const undo = toast.getByRole('button', { name: en.toast.undo });
	await undo.click();
	await expect(toast).toContainText(couldntSave);
	await expect(page.locator('[data-region="toast-alert"]')).toHaveText(en.state.couldntSave);
	await expect(page.locator('[data-region="toast-live"]')).toHaveText('');
	await expect(undo).toBeEnabled();

	// #4760 review: Undo again, failing again, is read out again: the alert region is filled once more.
	const fills = await page.locator('[data-region="toast-alert"]').evaluateHandle((el) => {
		const seen = { n: 0 };
		new MutationObserver(() => void (el.textContent === '' || seen.n++)).observe(el, {
			childList: true,
			characterData: true,
			subtree: true
		});
		return seen;
	});
	await undo.click();
	await expect.poll(() => fills.evaluate((s) => s.n)).toBe(1);
	await expect(page.locator('[data-region="toast-alert"]')).toHaveText(en.state.couldntSave);
	await expect(undo).toBeEnabled();
});
