// ENC-DS-117 C13 (02 C13; QA-08): SettingsRow and SettingsGroup in the /components/enc gallery, every state, at 390 /
// 320 / 1280, 100 % and 130 % text, all three phases, reduced motion on and off: no overflow, 44 px targets, contrast,
// the keyboard paths and no motion. axe (QA-09) runs over the section in the component project (tests/component).
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { PHASES, TEXT_SIZES, frameQuery } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';

test.describe.configure({ mode: 'serial' });

const WIDTHS = [390, 320, 1280];
// The section's rows are real screens' rows, in their catalogue copy.
const LINES = en.room.tvLyrics.lines.label;
const OUT = en.room.sound.out;

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

const url = (frame: 'phone' | 'wide', text: 100 | 130, phase: string, reduceMotion: boolean) =>
	`${gallery.baseURL}/components/enc/frame?${frameQuery({ frame, text, phase: phase as 'peak', reduceMotion, section: 'C13' })}`;

/** What the checks measure in the section. Disabled controls are exempt from contrast (SC 1.4.3). */
function measure(page: Page) {
	return page.locator('section#C13').evaluate((sec) => {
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
		const rows = [...sec.querySelectorAll<HTMLElement>('.setr')];
		const live = (el: Element) => !el.closest(':disabled, [aria-disabled="true"]');
		const texts = [
			...sec.querySelectorAll('.setr .tx > b, .setr .tx > small, .setr .val, .setgrp > h3, .setgrp > .fn')
		].filter(live);
		const targets = [
			...sec.querySelectorAll<HTMLElement>(':is(a, button).setr, .setr button, .setr [data-slot="toggle-group-item"]')
		];
		const saving = sec.querySelector('[data-state-name="saving"]');
		return {
			rows: rows.length,
			overflow: sec.scrollWidth > sec.clientWidth + 1 || rows.some((p) => p.scrollWidth > p.clientWidth + 1),
			offscreen: rows.some((p) => p.getBoundingClientRect().right > document.documentElement.clientWidth + 1),
			lowContrast: texts
				.map((p) => ({ text: (p.textContent ?? '').trim().slice(0, 30), r: ratio(p) }))
				.filter((p) => p.r < 4.5)
				.map((p) => `${p.text} ${p.r.toFixed(2)}`),
			small: targets.map((p) => p.getBoundingClientRect()).filter((r) => r.height < 44 || r.width < 44).length,
			// The saving spinner is the one thing that moves, and only with motion on.
			moving: document.getAnimations().filter((a) => {
				const el = (a.effect as KeyframeEffect | null)?.target ?? null;
				return sec.contains(el) && !saving?.contains(el);
			}).length,
			spinning: document
				.getAnimations()
				.filter((a) => saving?.contains((a.effect as KeyframeEffect | null)?.target ?? null)).length
		};
	});
}

test('QA-08: every C13 state renders with no overflow, readable contrast, 44 px targets and no motion, in every frame', async ({
	page
}) => {
	test.setTimeout(240_000);
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await gallery.open(page, '/components/enc/frame?section=C13', 'section#C13');
	for (const width of WIDTHS) {
		const frame = width === 1280 ? 'wide' : 'phone';
		await page.setViewportSize({ width, height: 844 });
		for (const text of TEXT_SIZES)
			for (const phase of PHASES)
				for (const reduceMotion of [false, true]) {
					const where = `C13 ${width} ${text}% ${phase}${reduceMotion ? ' reduced' : ''}`;
					await page.goto(url(frame, text, phase, reduceMotion), { waitUntil: 'networkidle' });
					await expect(page.locator('[data-state-name="error"] [role="alert"]').first()).toBeVisible();
					const m = await measure(page);
					// The real screens' rows since #5182.
					expect(m.rows, where).toBe(25);
					expect(m, where).toMatchObject({ overflow: false, offscreen: false, lowContrast: [], small: 0, moving: 0 });
					if (reduceMotion) expect(m.spinning, where).toBe(0);
				}
	}
	expect(errors).toEqual([]);
});

test('C13: toggle, stepper, segmented and radio save on change, by keyboard, with Saving… then ✓ Saved', async ({
	page
}) => {
	await page.goto(url('phone', 100, 'peak', false), { waitUntil: 'networkidle' });
	const state = (name: string) => page.locator(`[data-state-name="${name}"]`);

	// Toggle: the whole row is the switch, named by its label; Space flips it and the helper shows ✓ Saved.
	const quiet = state('group').getByRole('switch', { name: en.room.turns.grace.label });
	await expect(quiet).toHaveAttribute('aria-checked', 'true');
	await quiet.focus();
	await page.keyboard.press('Space');
	await expect(quiet).toHaveAttribute('aria-checked', 'false');
	await expect(quiet.getByRole('status')).toHaveText('Saved');

	// Stepper: − value + in a group named by the label; + is disabled at the limit.
	const lines = state('variants').getByRole('group', { name: LINES });
	await expect(lines.getByRole('button', { name: `More ${LINES}` })).toBeDisabled();
	await lines.getByRole('button', { name: `Less ${LINES}` }).click();
	await expect(lines.locator('output')).toHaveText('2');
	await expect(lines.getByRole('button', { name: `More ${LINES}` })).toBeEnabled();

	// Segmented: one pressed choice with a tick; the arrow moves and Space picks.
	const size = state('variants').getByRole('radio', { name: en.room.tvLyrics.size.bigger });
	await expect(size).toHaveAttribute('aria-checked', 'true');
	await expect(size.locator('svg')).toHaveCount(1);
	await size.focus();
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('Space');
	await expect(state('variants').getByRole('radio', { name: en.room.tvLyrics.size.huge })).toHaveAttribute(
		'aria-checked',
		'true'
	);

	// Radio rows: a named radiogroup, one tab stop; the arrow keys move and pick.
	const group = state('radio').getByRole('radiogroup', { name: OUT.label });
	const tv = group.getByRole('radio', { name: en.room.check.tv.name, exact: true });
	await expect(tv).toHaveAttribute('aria-checked', 'true');
	await expect(group.locator('[role="radio"][tabindex="0"]')).toHaveCount(1);
	await tv.focus();
	await page.keyboard.press('ArrowDown');
	const soundbar = group.getByRole('radio', { name: en.room.areas.soundValue.soundbar });
	await expect(soundbar).toBeFocused();
	await expect(soundbar).toHaveAttribute('aria-checked', 'true');
	await expect(tv).toHaveAttribute('aria-checked', 'false');
});

test('C13: select picks in a sheet of tick rows; destructive always asks first, red only for a danger', async ({
	page
}) => {
	await page.goto(url('phone', 100, 'peak', false), { waitUntil: 'networkidle' });
	const state = (name: string) => page.locator(`[data-state-name="${name}"]`);

	const select = state('select').getByRole('button', { name: new RegExp(`^${OUT.label}`) });
	await expect(select).toContainText(en.room.check.tv.name);
	await select.press('Enter');
	const sheet = page.getByRole('dialog', { name: OUT.label });
	await expect(sheet).toBeVisible();
	await sheet.getByRole('radio', { name: en.room.areas.soundValue.soundbar }).click();
	await expect(sheet).toBeHidden();
	await expect(select).toContainText(en.room.areas.soundValue.soundbar);

	const rows = state('destructive').getByRole('button');
	await expect(rows.nth(0)).toHaveClass(/danger/);
	await expect(rows.nth(0).locator('.chev')).toHaveCount(0);
	await expect(rows.nth(1)).not.toHaveClass(/danger/);
	await expect(rows.nth(1).locator('.chev')).toHaveCount(1);
	await rows.nth(0).click();
	const confirm = page.getByRole('alertdialog', { name: 'Delete your history?' });
	await expect(confirm).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(confirm).toBeHidden();

	// A confirm whose action fails stays open and says so.
	await rows.nth(2).click();
	const failing = page.getByRole('alertdialog', { name: 'Log out on this phone?' });
	await failing.getByRole('button', { name: 'Log out' }).click();
	await expect(failing.getByRole('alert')).toContainText("Couldn't save");
	await expect(failing).toBeVisible();
});

test('C13: saving, error, disabled and locked say what is going on', async ({ page }) => {
	await page.goto(url('phone', 100, 'peak', false), { waitUntil: 'networkidle' });
	const state = (name: string) => page.locator(`[data-state-name="${name}"]`);

	// Saving: the value shows at once and the control becomes Saving….
	const saving = state('saving').getByRole('switch');
	await expect(saving).toHaveAttribute('aria-checked', 'true');
	await expect(saving).toHaveAttribute('aria-busy', 'true');
	await expect(saving).toContainText('Saving…');

	// Error: the value goes back and the row says so; a div row carries its own Try again.
	const failed = state('error').getByRole('switch');
	await expect(failed).toHaveAttribute('aria-checked', 'false');
	await expect(failed.getByRole('alert')).toHaveText("Couldn't save · Try again");
	const stepper = state('error').locator('.setr').nth(1);
	await expect(stepper.locator('output')).toHaveText('3');
	await expect(stepper.getByRole('alert')).toContainText("Couldn't save");
	await expect(stepper.getByRole('button', { name: 'Try again' })).toBeVisible();

	// Disabled: a dashed control, described by the reason.
	const off = state('disabled').getByRole('switch');
	await expect(off).toBeDisabled();
	await expect(off).toHaveAccessibleDescription(en.you.phone.buzzCant);

	// Locked (C-24): with `onlocked`, a focusable button named by the label and who to ask; without it, inert text.
	const rows = state('locked').getByRole('button');
	await expect(rows).toHaveCount(1);
	await expect(rows).toHaveAccessibleName('Turns, TV look and sound Alex is the host · Ask Alex');
	const inert = state('locked').locator('div.setr.lock');
	await expect(inert).toHaveCount(1);
	await expect(inert).toContainText("Alex's phone is away, controls open in 2 min");
	await expect(state('locked').locator('[role="switch"], .tgl, .chev')).toHaveCount(0);
});

test('C13: rapid saves never flash an older value while an earlier save lands', async ({ page }) => {
	await page.goto(url('phone', 100, 'peak', false), { waitUntil: 'networkidle' });
	const row = page.locator('[data-state-name="rapid"]').getByRole('switch');
	await expect(row).toHaveAttribute('aria-checked', 'false');
	await row.click();
	await row.click();
	// The first save (on) lands 300 ms in, while the second (off) is still out; the row must keep showing off.
	const seen = await row.evaluate(
		(el) =>
			new Promise<string[]>((done) => {
				const out: string[] = [];
				const tick = setInterval(() => out.push(el.getAttribute('aria-checked') ?? ''), 15);
				setTimeout(() => (clearInterval(tick), done(out)), 800);
			})
	);
	expect(new Set(seen)).toEqual(new Set(['false']));
	await expect(row.getByRole('status')).toHaveText('Saved');
});
