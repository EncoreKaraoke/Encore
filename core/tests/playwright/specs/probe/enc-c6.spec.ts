// ENC-DS-110 C6 (02 C6; QA-08, QA-15): LineRow in the /components/enc gallery, every state, at 390 / 320 / 1280, 100 %
// and 130 % text, all three phases, reduced motion on and off: no overflow, 44 px controls, contrast, the grip's
// keyboard path with its announcements, the ⋯ menu, and a touch swipe. axe (QA-09) runs in the component project.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { PHASES, TEXT_SIZES, frameQuery } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'serial' });

const WIDTHS = [390, 320, 1280];

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

const url = (frame: 'phone' | 'wide', text: 100 | 130, phase: string, reduceMotion: boolean) =>
	`${gallery.baseURL}/components/enc/frame?${frameQuery({ frame, text, phase: phase as 'peak', reduceMotion, section: 'C6' })}`;

function measure(page: Page) {
	return page.locator('section#C6').evaluate((sec) => {
		const lum = (c: string) => {
			const [r, g, b] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
				const s = Number(v) / 255;
				return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
		};
		const bgOf = (el: Element | null): string => {
			for (let e = el; e; e = e.parentElement) {
				const bg = getComputedStyle(e).backgroundColor;
				if (bg && !/rgba\(.*, 0\)$/.test(bg) && bg !== 'transparent') return bg;
			}
			return getComputedStyle(document.documentElement).backgroundColor;
		};
		const ratio = (el: Element) => {
			const [a, b] = [lum(getComputedStyle(el).color), lum(bgOf(el))].sort((x, y) => y - x);
			return (a! + 0.05) / (b! + 0.05);
		};
		const rows = [...sec.querySelectorAll<HTMLElement>('[data-line-row]')];
		const texts = [
			...sec.querySelectorAll(
				'[data-line-row] .tx b, [data-line-row] .line2, [data-line-row] .bad, [data-line-row] .n, [data-line-row] .pl'
			)
		];
		const controls = [...sec.querySelectorAll<HTMLElement>('[data-line-row] .ctl button, [data-line-row] .fixbtn')];
		return {
			rows: rows.length,
			overflow: sec.scrollWidth > sec.clientWidth + 1 || rows.some((r) => r.scrollWidth > r.clientWidth + 1),
			offscreen: rows.some((r) => r.getBoundingClientRect().right > document.documentElement.clientWidth + 1),
			lowContrast: texts
				.filter((p) => (p.textContent ?? '').trim())
				.map((p) => ({ text: (p.textContent ?? '').trim().slice(0, 24), r: ratio(p) }))
				.filter((p) => p.r < 4.5)
				.map((p) => `${p.text} ${p.r.toFixed(2)}`),
			small: controls.map((c) => c.getBoundingClientRect()).filter((r) => r.height < 44 || r.width < 44).length,
			moving: document.getAnimations().filter((a) => sec.contains((a.effect as KeyframeEffect | null)?.target ?? null))
				.length
		};
	});
}

test('QA-08: every C6 state renders with no overflow, readable contrast, 44 px controls and no motion, in every frame', async ({
	page
}) => {
	test.setTimeout(240_000);
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await gallery.open(page, '/components/enc/frame?section=C6', 'section#C6');
	for (const width of WIDTHS) {
		const frame = width === 1280 ? 'wide' : 'phone';
		await page.setViewportSize({ width, height: 844 });
		for (const text of TEXT_SIZES)
			for (const phase of PHASES)
				for (const reduceMotion of [false, true]) {
					const where = `C6 ${width} ${text}% ${phase}${reduceMotion ? ' reduced' : ''}`;
					await page.goto(url(frame, text, phase, reduceMotion), { waitUntil: 'networkidle' });
					await page.locator('section#C6').waitFor();
					const m = await measure(page);
					// #5152 added playlist-gone, a crate of three and mine-held.
					expect(m.rows, where).toBe(19);
					expect(m, where).toMatchObject({ overflow: false, offscreen: false, lowContrast: [], small: 0, moving: 0 });
				}
	}
	expect(errors).toEqual([]);
});

test('C6: the grip picks up with Space, moves with the arrows, drops with Enter, and says each step', async ({
	page
}) => {
	await page.goto(url('phone', 100, 'peak', false), { waitUntil: 'networkidle' });
	const list = page.locator('[data-state-name="everyone"]');
	const grip = list.getByRole('button', { name: /^Move Dancing Queen, Priya/ });
	await grip.focus();
	await page.keyboard.press('ArrowDown');
	await expect(list.locator('[aria-live]').first()).toHaveText('Press Space to pick up Dancing Queen first.');
	await page.keyboard.press('Space');
	await expect(grip).toHaveAttribute('aria-pressed', 'true');
	await expect(list.locator('[data-line-row]').first()).toHaveClass(/drag/);
	await page.keyboard.press('ArrowDown');
	await expect(list.locator('[aria-live]').first()).toHaveText('Dancing Queen, 2nd of 3');
	await page.keyboard.press('Enter');
	await expect(list.locator('[data-line-row] .tx b')).toHaveText([
		"Don't Stop Me Now",
		'Dancing Queen',
		'Bohemian Rhapsody, the full seven minute version'
	]);
	// Escape puts it back where it was.
	const again = list.getByRole('button', { name: /^Move Dancing Queen, Priya/ });
	await again.focus();
	await page.keyboard.press('Space');
	await page.keyboard.press('ArrowUp');
	await page.keyboard.press('Escape');
	await expect(again).toHaveAttribute('aria-pressed', 'false');
	await expect(list.locator('[data-line-row] .tx b').nth(1)).toHaveText('Dancing Queen');
});

// C-ROW-01: at 320 × 130 % the long title wraps, so the three rows differ in height (the long one is the tallest).
// A drag that brings the row's middle onto another row's middle lands in that row's place, every way round.
test('C-ROW-01: a grip drag lands where it is dropped when the rows are of mixed height, 320 × 130 %', async ({
	page
}) => {
	const titles = ['Dancing Queen', "Don't Stop Me Now", 'Bohemian Rhapsody, the full seven minute version'];
	await page.setViewportSize({ width: 320, height: 844 });
	for (let from = 0; from < 3; from++)
		for (let to = 0; to < 3; to++) {
			if (to === from) continue;
			const where = `drag ${from + 1} → ${to + 1}`;
			await page.goto(url('phone', 130, 'peak', true), { waitUntil: 'networkidle' });
			const list = page.locator('[data-state-name="everyone"]');
			await list.evaluate((el) => el.scrollIntoView({ block: 'start' }));
			const rows = list.locator('[data-line-row]');
			const boxes = await rows.evaluateAll((els) =>
				els.map((el) => {
					const r = el.getBoundingClientRect();
					return { mid: r.top + r.height / 2, height: r.height };
				})
			);
			const heights = boxes.map((b) => b.height);
			expect(Math.max(...heights), `${where}: mixed heights ${heights.join(', ')}`).toBeGreaterThan(
				1.5 * Math.min(...heights)
			);
			const name = new RegExp(`^Move ${titles[from]!.slice(0, 8)}`);
			const grip = (await list.getByRole('button', { name }).boundingBox())!;
			const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
			await page.mouse.move(x, y);
			await page.mouse.down();
			await page.mouse.move(x, y + boxes[to]!.mid - boxes[from]!.mid, { steps: 8 });
			await page.mouse.up();
			const want = [...titles];
			want.splice(to, 0, ...want.splice(from, 1));
			await expect(list.locator('[data-line-row] .tx b'), where).toHaveText(want);
		}
});

test('C6: ⋯ opens the menu inline under its row; each context offers its own items', async ({ page }) => {
	await page.goto(url('phone', 100, 'peak', false), { waitUntil: 'networkidle' });
	const state = (name: string) => page.locator(`[data-state-name="${name}"]`);

	const more = state('everyone').getByRole('button', { name: /^More for Dancing Queen/ });
	await more.click();
	const menu = state('everyone').getByRole('menu');
	await expect(menu.getByRole('menuitem')).toHaveText([
		'Play next',
		'Remove from the line',
		'Remove Priya from the room…'
	]);
	await expect(menu.getByRole('menuitem', { name: 'Play next' })).toBeDisabled();
	// #4565: focus skips the danger Remove for the first safe item (the person one asks first), so Enter, Enter
	// never removes the turn.
	await expect(menu.getByRole('menuitem', { name: 'Remove Priya from the room…' })).toBeFocused();
	await page.keyboard.press('ArrowUp');
	await expect(menu.getByRole('menuitem', { name: 'Remove from the line' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);
	await expect(more).toBeFocused();

	await state('mine')
		.getByRole('button', { name: /^More for Mr. Brightside/ })
		.click();
	// G-21: the context's extras come before Remove, which is always last.
	await expect(state('mine').getByRole('menuitem')).toHaveText([
		'Move up',
		'Move down',
		'Swap song',
		'Save to playlist',
		'Wait a turn',
		'Remove'
	]);
	await expect(state('mine').getByRole('menuitem', { name: 'Move up' })).toBeDisabled();

	await state('playlist')
		.getByRole('button', { name: /^More for Mr. Brightside/ })
		.click();
	await expect(state('playlist').getByRole('menuitem')).toHaveText(['Move up', 'Move down', 'Remove from Road trip']);
	await expect(state('playlist').getByRole('menuitem', { name: 'Move down' })).toBeDisabled();
});

test('C6: locked, offline and failed rows lose what they cannot do', async ({ page }) => {
	await page.goto(url('phone', 100, 'peak', false), { waitUntil: 'networkidle' });
	const state = (name: string) => page.locator(`[data-state-name="${name}"]`);

	// Locked: others' rows have no grip and no ⋯; your row keeps ⋯ with the note, and no grip.
	const [other, own] = [
		state('locked').locator('[data-line-row]').nth(0),
		state('locked').locator('[data-line-row]').nth(1)
	];
	await expect(other.getByRole('button')).toHaveCount(0);
	await expect(own.locator('.grip')).toHaveCount(0);
	await own.getByRole('button', { name: /^More for/ }).click();
	await expect(state('locked').getByRole('menu')).toContainText('Alex locked the line');
	await expect(state('locked').getByRole('menuitem')).toHaveText(['Remove']);

	// Offline: no grips; others read-only; your row can still be removed.
	await expect(state('offline').locator('.grip')).toHaveCount(0);
	await expect(state('offline').locator('[data-line-row]').nth(0).getByRole('button')).toHaveCount(0);
	await expect(state('offline')).toContainText('Saved on this phone');

	// Failed: one ⚠ named Problem, no grip or swipe, Try again and Pick another on the row, and Remove in ⋯ (D-11).
	const bad = state('mine').locator('[data-line-row].err');
	await expect(bad.getByRole('img', { name: 'Problem' })).toBeVisible();
	await expect(bad.locator('.grip, .swx')).toHaveCount(0);
	await expect(bad.locator('.fixbtn')).toHaveText(['Try again', 'Pick another']);
	await expect(bad).toContainText("Can't make your song");
	await bad.getByRole('button', { name: /^More for/ }).click();
	await expect(state('mine').getByRole('menuitem')).toHaveText(['Remove']);
	await page.keyboard.press('Escape');

	// H-06 §5: a turn picking another song yields its place: it says so, no grip, and ⋯ has Remove but no Play next.
	const picking = state('picking').locator('[data-line-row]');
	await expect(picking).toContainText('Picking another song');
	await expect(picking.locator('.grip')).toHaveCount(0);
	await picking.getByRole('button', { name: /^More for/ }).click();
	await expect(state('picking').getByRole('menuitem')).toHaveText(['Remove from the line']);
});

test('C6: a touch swipe left opens Remove past 44 px; a mostly vertical drag is a scroll', async ({ browser }) => {
	const ctx = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } });
	const page = await ctx.newPage();
	await page.goto(url('phone', 100, 'peak', true), { waitUntil: 'networkidle' });
	const row = page.locator('[data-state-name="mine"] [data-line-row]').first();
	await row.scrollIntoViewIfNeeded();
	const box = (await row.boundingBox())!;
	const swipe = async (dx: number, dy: number) => {
		const x = box.x + box.width / 2;
		const y = box.y + box.height / 2;
		await row.dispatchEvent('pointerdown', { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, button: 0 });
		for (let i = 1; i <= 5; i++)
			await row.dispatchEvent('pointermove', {
				pointerId: 7,
				pointerType: 'touch',
				clientX: x + (dx * i) / 5,
				clientY: y + (dy * i) / 5
			});
		await row.dispatchEvent('pointerup', { pointerId: 7, pointerType: 'touch', clientX: x + dx, clientY: y + dy });
	};
	await swipe(-30, 80);
	await expect(row).not.toHaveAttribute('style', /translateX/);
	await swipe(-70, 4);
	await expect(row).toHaveAttribute('style', /translateX\(-88px\)/);
	await expect(row.locator('.swx')).toHaveAttribute('aria-hidden', 'true');
	await ctx.close();
});

// ENC-WIDE-006 (C-ROW-05, R3-13): wide with a mouse, a drag never swipes, ⋯ is always there, and the grip waits
// for hover or keyboard focus, its 44 px box kept the whole time.
test('WIDE-006: with a mouse at 1280 a drag does not swipe and ⋯ shows; the grip shows on hover and on focus', async ({
	browser
}) => {
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
	const page = await ctx.newPage();
	await page.goto(url('wide', 100, 'peak', true), { waitUntil: 'networkidle' });
	expect(await page.evaluate(() => matchMedia('(pointer: fine)').matches)).toBe(true);
	const row = page.locator('[data-state-name="mine"] [data-line-row]').first();
	const more = row.locator('.more');
	const grip = row.locator('.grip');
	await row.scrollIntoViewIfNeeded();
	const opacity = (l: typeof grip) => l.evaluate((el) => Number(getComputedStyle(el).opacity));
	// Park the mouse off the row first, so nothing hovers it.
	await page.mouse.move(2, 2);
	await expect(more).toBeVisible();
	expect(await opacity(more)).toBe(1);
	expect(await opacity(grip)).toBe(0);
	const size = (await grip.boundingBox())!;
	expect([Math.round(size.width), Math.round(size.height)]).toEqual([44, 44]);

	// A left drag across the row with the mouse is not a swipe.
	const box = (await row.boundingBox())!;
	const y = box.y + box.height / 2;
	await page.mouse.move(box.x + box.width / 2, y);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2 - 120, y + 2, { steps: 8 });
	await page.mouse.up();
	await expect(row).not.toHaveAttribute('style', /translateX/);

	// Hover: the mouse is over the row, so the grip shows (at once: reduced motion).
	await expect.poll(() => opacity(grip)).toBe(1);
	await page.mouse.move(2, 2);
	await expect.poll(() => opacity(grip)).toBe(0);
	// Keyboard focus anywhere in the row shows it too.
	await more.focus();
	await expect.poll(() => opacity(grip)).toBe(1);
	await grip.focus();
	expect(await opacity(grip)).toBe(1);
	expect(await grip.evaluate((el) => el === document.activeElement)).toBe(true);
	await ctx.close();
});

// H-06's frame of the picking row: H06_SHOTS=<dir> writes it; any other run skips this.
test('frame: a picking row with its ⋯ open, 390', async ({ page }) => {
	const dir = process.env.H06_SHOTS;
	test.skip(!dir, 'H06_SHOTS not set');
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(url('phone', 100, 'peak', true), { waitUntil: 'networkidle' });
	const state = page.locator('[data-state-name="picking"]');
	await state.getByRole('button', { name: /^More for/ }).click();
	await state.scrollIntoViewIfNeeded();
	await state.screenshot({ path: `${dir}/picking-390.png` });
});

test('C6: from the menu itself, ArrowUp takes the last item and ArrowDown the first (an all-danger menu starts there)', async ({
	page
}) => {
	await page.goto(url('phone', 100, 'peak', false), { waitUntil: 'networkidle' });
	const row = page.locator('[data-state-name="mine"]');
	await row.getByRole('button', { name: /^More for Mr. Brightside/ }).click();
	const menu = row.getByRole('menu');
	await menu.focus();
	await page.keyboard.press('ArrowUp');
	await expect(menu.getByRole('menuitem', { name: 'Remove' })).toBeFocused();
	await menu.focus();
	await page.keyboard.press('ArrowDown');
	// Move up is disabled on the first row but stays in the arrow order, aria-disabled (G-21 §6, #4980).
	const moveUp = menu.getByRole('menuitem', { name: 'Move up' });
	await expect(moveUp).toBeFocused();
	await expect(moveUp).toHaveAttribute('aria-disabled', 'true');
});
