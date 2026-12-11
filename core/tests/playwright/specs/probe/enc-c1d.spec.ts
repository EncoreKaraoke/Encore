// ENC-DS-104 C1d (02 C1d; QA-08): PlaybackRow in the /components/enc gallery, every state, at 390 / 320 / 1280, 100 %
// and 130 % text, all three phases, reduced motion on and off: no overflow, 44 px targets, contrast, the keyboard path
// and no motion. axe (QA-09) runs over the section in the component project (tests/component/gallery.spec.ts).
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
	`${gallery.baseURL}/components/enc/frame?${frameQuery({ frame, text, phase: phase as 'peak', reduceMotion, section: 'C1d' })}`;

/** What the checks measure in the section, in the page. Disabled buttons are exempt from contrast (SC 1.4.3). */
function measure(page: Page) {
	return page.locator('section#C1d').evaluate((sec) => {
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
		const buttons = [...sec.querySelectorAll<HTMLButtonElement>('.pbb')];
		const texts = [...sec.querySelectorAll('.pbb:not(:disabled) > span:last-child, .note')];
		return {
			count: buttons.length,
			overflow: sec.scrollWidth > sec.clientWidth + 1 || buttons.some((p) => p.scrollWidth > p.clientWidth + 1),
			offscreen: buttons.some((p) => p.getBoundingClientRect().right > document.documentElement.clientWidth + 1),
			lowContrast: texts
				.map((p) => ({ text: (p.textContent ?? '').trim(), r: ratio(p) }))
				.filter((p) => p.r < 4.5)
				.map((p) => `${p.text} ${p.r.toFixed(2)}`),
			small: buttons
				.map((p) => p.querySelector('.o')!.getBoundingClientRect())
				.filter((r) => r.height < 44 || r.width < 44).length,
			moving: document.getAnimations().filter((a) => sec.contains((a.effect as KeyframeEffect | null)?.target ?? null))
				.length
		};
	});
}

test('QA-08: every C1d state renders with no overflow, readable contrast, 44 px targets and no motion, in every frame', async ({
	page
}) => {
	test.setTimeout(240_000);
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await gallery.open(page, '/components/enc/frame?section=C1d', 'section#C1d');
	for (const width of WIDTHS) {
		const frame = width === 1280 ? 'wide' : 'phone';
		await page.setViewportSize({ width, height: 844 });
		for (const text of TEXT_SIZES)
			for (const phase of PHASES)
				for (const reduceMotion of [false, true]) {
					const where = `C1d ${width} ${text}% ${phase}${reduceMotion ? ' reduced' : ''}`;
					await page.goto(url(frame, text, phase, reduceMotion), { waitUntil: 'networkidle' });
					await page.locator('section#C1d').waitFor();
					const m = await measure(page);
					// 21, and the two skip-locked states' buttons since #5182.
					expect(m.count, where).toBe(27);
					expect(m, where).toMatchObject({ overflow: false, offscreen: false, lowContrast: [], small: 0, moving: 0 });
				}
	}
	expect(errors).toEqual([]);
});

test('C1d: each state says what it is, and the keyboard path toggles Pause and Resume', async ({ page }) => {
	await page.goto(url('phone', 100, 'peak', false), { waitUntil: 'networkidle' });
	const state = (name: string) => page.locator(`[data-state-name="${name}"]`).getByRole('group', { name: 'Playback' });

	const playing = state('playing');
	await expect(playing.getByRole('button')).toHaveText(['Restart', 'Pause', 'Skip']);
	await expect(state('paused').getByRole('button')).toHaveText(['Restart', 'Resume', 'Skip']);
	await expect(state('my-song').getByRole('button')).toHaveText(['Restart', 'Pause', 'End song']);

	// Locked: still focusable and enabled, named for who to ask, drawn with the lock.
	const locked = state('locked').getByRole('button');
	await expect(locked).toHaveCount(3);
	for (const b of await locked.all()) {
		await expect(b).toBeEnabled();
		await expect(b).toHaveAccessibleName(/: locked by Alex\. Ask Alex$/);
	}
	await expect(state('locked').locator('.pbb.lk .o')).toHaveCount(3);
	// With no `lock` passed, the name falls back to the host rather than a blank.
	const noHost = state('locked-no-host').getByRole('button');
	for (const [i, label] of ['Restart', 'Pause', 'Skip'].entries())
		await expect(noHost.nth(i)).toHaveAccessibleName(`${label}: locked by the host`);

	// Pre-party: disabled, with no reason under it (lean). Offline: disabled, and described by its one-line reason.
	for (const b of await state('pre-party').getByRole('button').all()) await expect(b).toBeDisabled();
	for (const [name, reason] of [['offline', "Reconnecting… Changes wait until you're back."]] as const) {
		const g = state(name);
		for (const b of await g.getByRole('button').all()) await expect(b).toBeDisabled();
		await expect(g).toHaveAccessibleDescription(reason);
	}

	// Tab reaches Restart, Pause and Skip in order; Space on Pause swaps it to Resume, word and icon.
	const pause = playing.getByRole('button', { name: 'Pause' });
	await page.locator('body').press('Tab');
	for (let i = 0; i < 10 && !(await pause.evaluate((el) => el === document.activeElement)); i++)
		await page.keyboard.press('Tab');
	await expect(pause).toBeFocused();
	const iconBefore = await pause.locator('svg').innerHTML();
	await page.keyboard.press('Space');
	const resume = playing.getByRole('button', { name: 'Resume' });
	await expect(resume).toBeFocused();
	expect(await resume.locator('svg').innerHTML()).not.toBe(iconBefore);
	await page.keyboard.press('Tab');
	await expect(playing.getByRole('button', { name: 'Skip' })).toBeFocused();
});
