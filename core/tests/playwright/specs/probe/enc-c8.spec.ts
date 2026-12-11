// C8 BUTTONS, KEY STEPPER (ENC-DS-112, QA-08) in the A-03 gallery: every state at 390 and 1280, 100 % and 130 %,
// three phases, reduced motion on and off. No overflow, tap targets, text contrast, the keyboard path, and motion.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { FRAMES, PHASES, TEXT_SIZES, frameQuery } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: `${page.url()}\n${await page.content().catch(() => '')}` });
});

interface Reading {
	what: string;
	height: number;
	width: number;
	overflow: boolean;
	ratio: number | null;
	transition: string;
}

/** Every button in the shown section: its box, whether its label overflows, and its text contrast. */
function readButtons(page: Page): Promise<Reading[]> {
	return page.evaluate(() => {
		const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
		const lum = ([r, g, b]: number[]) => {
			const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
			return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
		};
		// The first ancestor-or-self with an opaque fill (alpha 1); the frame root is always one.
		const fill = (el: Element | null): number[] => {
			for (let n = el; n; n = n.parentElement) {
				const c = rgb(getComputedStyle(n).backgroundColor);
				if (c.length >= 3 && (c[3] === undefined || c[3] === 1)) return c;
			}
			return [0, 0, 0];
		};
		const all = document.querySelectorAll<HTMLElement>(
			'section [data-slot="button"], section [role="group"] button, section [data-slot="toggle-group-item"]'
		);
		return [...all].map((el) => {
			const cs = getComputedStyle(el);
			const r = el.getBoundingClientRect();
			const [a, b] = [lum(rgb(cs.color)), lum(fill(el))];
			const disabled = el.matches(':disabled, [aria-disabled="true"]');
			const tag = el.dataset.variant ?? el.dataset.size ?? el.dataset.state ?? '';
			return {
				what: `${tag}:${el.getAttribute('aria-label') ?? el.textContent?.trim()}`,
				height: r.height,
				width: r.width,
				overflow: el.scrollWidth > el.clientWidth + 1 || r.right > document.documentElement.clientWidth + 1,
				// SC 1.4.3 exempts inactive controls; they are measured by the dashed border instead.
				ratio: disabled ? null : (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
				transition: cs.transitionDuration
			};
		});
	});
}

const SECTIONS = ['C8', 'KeyStepper', 'GuideSwitch'] as const;
const FLOOR = { C8: 15, KeyStepper: 7, GuideSwitch: 11 };
const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

test('QA-08: every C8 and KeyStepper state at 390 / 1280 × 100 / 130 % × 3 phases × motion on / off', async ({
	page
}) => {
	test.setTimeout(240_000);
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await gallery.open(page, '/components/enc/frame?section=C8', '[data-section="C8"]');
	for (const frame of ['phone', 'wide'] as const) {
		await page.setViewportSize({ width: FRAMES[frame].width, height: FRAMES[frame].height });
		for (const text of TEXT_SIZES)
			for (const phase of PHASES)
				for (const reduceMotion of [false, true])
					for (const section of SECTIONS) {
						const q = frameQuery({ frame, text, phase, reduceMotion, section });
						await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
						await page.locator(`[data-section="${section}"]`).waitFor();
						const read = await readButtons(page);
						expect(read.length, q).toBeGreaterThan(FLOOR[section]);
						for (const r of read) {
							const where = `${q} ${r.what}`;
							expect(r.overflow, `${where}: label overflows`).toBe(false);
							expect(r.height, `${where}: tap height`).toBeGreaterThanOrEqual(44);
							if (r.ratio !== null) expect(r.ratio, `${where}: text contrast`).toBeGreaterThanOrEqual(4.5);
							// The guide items have no transition at all (DS-008); the buttons' press scale goes to 0 s.
							if (reduceMotion) expect(r.transition, `${where}: transition`).toBe('0s');
							else if (section !== 'GuideSwitch') expect(r.transition, `${where}: transition`).not.toBe('0s');
						}
						if (section === 'C8') {
							const h = (sel: string) => box(page, sel);
							expect((await h('[data-size="action"]')).height, q).toBeGreaterThanOrEqual(56);
							expect((await h('[data-size="tall"]')).height, q).toBeGreaterThanOrEqual(72);
							const icon = await h('[data-size="icon"]');
							expect([icon.width >= 48, icon.height >= 48], q).toEqual([true, true]);
						} else if (section === 'KeyStepper') {
							const sizes = await page
								.locator('[data-state="live"] button')
								.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
							expect(sizes, q).toEqual([52, 52]);
						}
					}
	}
	expect(errors).toEqual([]);
});

test('C8: a disabled button is dashed, inert, and names its reason through aria-describedby', async ({ page }) => {
	await page.goto(`${gallery.baseURL}/components/enc/frame?section=C8`, { waitUntil: 'networkidle' });
	const off = page.locator('[data-state="disabled"]');
	await expect(off).toBeDisabled();
	await expect(off).toHaveCSS('border-top-style', 'dashed');
	const id = await off.getAttribute('aria-describedby');
	await expect(page.locator(`[id="${id}"]`)).toHaveText(/\S/);
	await expect(off).toHaveAccessibleDescription(/\S/);
});

test('C8 Enter / Space, KeyStepper: Enter and Space step the key; − and + stop at the limits', async ({ page }) => {
	await page.goto(`${gallery.baseURL}/components/enc/frame?section=KeyStepper`, { waitUntil: 'networkidle' });
	const live = page.locator('[data-state="live"]');
	const value = live.locator('[aria-live="polite"] b');
	await expect(value).toHaveText('0');
	await live.getByRole('button', { name: 'Key up' }).focus();
	await page.keyboard.press('Enter');
	await expect(value).toHaveText('+1');
	await page.keyboard.press('Space');
	await expect(value).toHaveText('+2');
	await live.getByRole('button', { name: 'Key down' }).focus();
	for (let i = 0; i < 8; i++) await page.keyboard.press('Enter');
	await expect(value).toHaveText('−4');
	await expect(live.getByRole('button', { name: 'Key down' })).toBeDisabled();
	await expect(page.locator('[data-state="max"]').getByRole('button', { name: 'Key up' })).toBeDisabled();
	await expect(page.locator('[data-state="live"] [role="group"]')).toHaveAccessibleName('Key');
});

test('C8: the primary glows, and its press scales down (no filter)', async ({ page }) => {
	await page.goto(`${gallery.baseURL}/components/enc/frame?section=C8`, { waitUntil: 'networkidle' });
	const primary = page.locator('[data-variant="primary"]');
	await expect(primary).not.toHaveCSS('box-shadow', 'none');
	await expect(primary).toHaveCSS('filter', 'none');
	await expect(primary).toHaveCSS('min-height', '56px');
	// tailwind-merge once read the size utilities as colours and dropped one or the other.
	await expect(primary).toHaveCSS('font-size', '17px');
	await expect(page.locator('[data-size="tall"]')).toHaveCSS('font-size', '24px');
	await expect(page.locator('[data-size="tall"]')).toHaveCSS('color', 'rgb(12, 20, 48)');
});

test('GuideSwitch: one option is always pressed, in the late lilac; the keyboard moves it', async ({ page }) => {
	await page.goto(`${gallery.baseURL}/components/enc/frame?section=GuideSwitch`, { waitUntil: 'networkidle' });
	const live = page.locator('[data-state="live"]');
	const item = (name: string) => live.getByRole('radio', { name, exact: true });
	const on = () => live.locator('[data-state="on"]');
	await expect(on()).toHaveText('Low');
	// accent.late is the lilac neon (#b9a2ff).
	await expect(on()).toHaveCSS('background-color', 'rgb(185, 162, 255)');
	// The shared toggle item paints no UA outset button border.
	await expect(item('Off')).toHaveCSS('border-top-width', '0px');
	await item('Low').click();
	await expect(on()).toHaveText('Low');
	await item('Full').click();
	await expect(on()).toHaveText('Full');
	await item('Full').focus();
	await page.keyboard.press('ArrowLeft');
	await page.keyboard.press('Space');
	await expect(on()).toHaveText('Low');
	await expect(live.locator('[data-state="on"]')).toHaveCount(1);
	const off = page.locator('[data-state="disabled"]');
	for (const name of ['Off', 'Low', 'Full']) await expect(off.getByRole('radio', { name })).toBeDisabled();
});

test('#5489: ⋯ opens a fine guide level; a step sends it, and Off / Low / Full stay the quick choices', async ({
	page
}) => {
	await page.goto(`${gallery.baseURL}/components/enc/frame?section=GuideSwitch`, { waitUntil: 'networkidle' });
	const fine = page.locator('[data-state="fine"]');
	const more = fine.getByRole('button', { name: 'More guide levels' });
	const slider = fine.getByRole('slider', { name: 'Guide level' });
	await expect(more).toHaveAttribute('aria-expanded', 'false');
	await expect(slider).toHaveCount(0);
	await more.click();
	await expect(more).toHaveAttribute('aria-expanded', 'true');
	await expect(slider).toHaveAttribute('aria-valuenow', '35');
	await expect(slider).toHaveAttribute('aria-valuetext', '35%');
	await slider.focus();
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowRight');
	// FieldSlider sends once the guest settles (200 ms), as one level.
	await expect(fine).toHaveAttribute('data-level', '0.37');
	await expect(slider).toHaveAttribute('aria-valuetext', '37%');
	await expect(fine.locator('[data-state="on"]')).toHaveText('Low');
	// A quick choice still sets the whole level, and the slider follows it.
	await fine.getByRole('radio', { name: 'Full', exact: true }).click();
	await expect(fine).toHaveAttribute('data-level', '1');
	await expect(slider).toHaveAttribute('aria-valuenow', '100');
	await expect(slider).toHaveAttribute('aria-valuetext', '100%');
	// Back to the level the slider last sent: after a level set elsewhere, that is a new write, not a repeat.
	await slider.focus();
	for (let i = 0; i < 63; i++) await page.keyboard.press('ArrowLeft');
	await expect(fine).toHaveAttribute('data-level', '0.37');
	await expect(fine.locator('[data-state="on"]')).toHaveText('Low');
	await expect(slider).toHaveAttribute('aria-valuetext', '37%');
	await more.click();
	await expect(slider).toHaveCount(0);
	// No ⋯ where the screen sends no fine level.
	await expect(page.locator('[data-state="live"]').getByRole('button', { name: 'More guide levels' })).toHaveCount(0);
});
