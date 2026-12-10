// ENC-YOU-130 (G-30): Name and colour at /you/name on a real build, previewed (DL-BLD-58), with two people in a real
// room. AT-04's parity pairs are G-30's in tests/parity; AT-09 (reduced motion) is SlotPicker's own (G-01).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { expectOfflineTap } from '../../world/toast';
import { quality, watchQuality, formatFailures } from '../../../parity/quality';
import { en } from '$lib/copy/en';

const SIZES = {
	p320: { width: 320, height: 640 },
	p390: { width: 390, height: 844 },
	t768: { width: 768, height: 1024 },
	w1280: { width: 1280, height: 800 }
} as const;

const SAVE = '[data-region="actions"] button';
const field = (page: Page) => page.getByLabel('Your name', { exact: true });
const slots = (page: Page) => page.getByRole('group', { name: 'Your colour' }).getByRole('button');
const text130 = (page: Page) => page.evaluate(() => (document.documentElement.style.fontSize = '130%'));

test.describe('previewed', () => {
	test('G-30-AT-03, AT-07, AT-08: You → Name and colour; Space picks a slot, Enter saves; the toast, then /you shows the new name; Back skips /you/name', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.goto('/');
		await sam.goto('/you');
		await sam.getByRole('link', { name: /^Name and colour/ }).click();
		await expect(sam).toHaveURL(/\/you\/name$/);
		await expect(sam.locator('h1')).toBeFocused();
		await expect(field(sam)).toHaveValue('Sam');
		// The 10 slots, every one pickable: Tomato by keyboard.
		await expect(slots(sam)).toHaveCount(10);
		const tomato = sam.getByRole('button', { name: /^Tomato/ });
		await tomato.focus();
		await sam.keyboard.press('Space');
		await expect(tomato).toHaveAttribute('aria-pressed', 'true');
		await field(sam).fill('Sammy');
		// The preview follows the draft.
		await expect(sam.locator('[data-region="preview"]')).toContainText('Sammy');
		await field(sam).press('Enter');
		await expect(sam.locator('[data-sonner-toast]')).toContainText('Saved. The TV and the line show Sammy now.');
		await expect(sam).toHaveURL(/\/you$/);
		await expect(sam.locator('main')).toContainText('Sammy');
		// Save replaced /you/name with /you: Back goes to the page before You, never to /you/name.
		await sam.goBack();
		await expect(sam).toHaveURL(/:\d+\/$/);
	});

	test('G-30-AT-05, AT-06: a name someone here has is refused with its plate, and typing clears it; a held slot says who has it too', async ({
		world
	}) => {
		await world.openPhone('Priya');
		const sam = await world.openPhone('Sam');
		await sam.goto('/you/name');
		await expect(field(sam)).toHaveValue('Sam');
		// Priya's slot: "Priya too" under it, "{colour}, Priya has it too" as its name; a free one is named by its colour.
		const held = sam.getByRole('button', { name: /, Priya has it too$/ });
		await expect(held).toHaveCount(1);
		await expect(held.locator('xpath=..')).toContainText('Priya too');
		const labels = await slots(sam).evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label') ?? ''));
		const free = labels.findIndex((l) => !l.includes('has it too'));
		await expect(slots(sam).nth(free).locator('xpath=..')).toContainText(labels[free]!);
		await expect(slots(sam).nth(free).locator('xpath=..')).not.toContainText('too');
		// "priya " is Priya's name, any case and trimmed.
		await field(sam).fill('priya ');
		// Tapped straight from the field: the Now bar coming back must not move Save out from under the tap.
		await sam.locator(SAVE).click();
		const plate = sam.getByRole('alert');
		await expect(plate).toContainText("Priya's taken");
		await expect(plate).toContainText('Someone called Priya is here tonight. Try another, like Priya B.');
		await expect(field(sam)).toHaveAttribute('aria-invalid', 'true');
		await expect(field(sam)).toBeFocused();
		await sam.keyboard.type('x');
		await expect(plate).toHaveCount(0);
		await expect(sam).toHaveURL(/\/you\/name$/);
	});

	test('G-30-AT-01, AT-10, #5130: at 320 with 130 % text Save is in view without scrolling; offline it waits, a tap toasts, no reason line', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 320, height: 640 });
		await sam.goto('/you/name');
		await expect(field(sam)).toHaveValue('Sam');
		await text130(sam);
		await expect(sam.locator(SAVE)).toBeInViewport({ ratio: 1 });
		expect(await sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		await sam.context().setOffline(true);
		await expect(sam.locator(SAVE)).toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });
		await expectOfflineTap(sam, sam.locator(SAVE));
		await expect(sam.locator('[data-region="actions"]')).not.toContainText("Changes wait until you're back.");
		await sam.context().setOffline(false);
		await expect(sam.locator(SAVE)).toBeEnabled();
	});

	test('G-30-AT-07 TV half (#5170): the TV shows the saved name in its new colour at once', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		// The host's chip is the TV's one name with a colour while the room is empty (T-01).
		expect((await sam.request.post('/api/room/host')).status()).toBe(200);
		const tv = await world.openTv();
		const chip = tv.locator('[data-host]');
		await expect(chip).toContainText('Sam');
		await sam.goto('/you/name');
		await sam.getByRole('button', { name: /^Tomato/ }).click();
		await field(sam).fill('Sammy');
		await sam.locator(SAVE).click();
		await expect(sam.locator('[data-sonner-toast]')).toContainText('Saved. The TV and the line show Sammy now.');
		await expect(chip).toContainText('Sammy');
		// Tomato is the seventh slot: `color.singer.7`.
		await expect(chip.locator('.avatar')).toHaveAttribute('style', /--c:\s*var\(--enc-color-singer-7\)/);
	});

	test('G-30-AT-02: quality at 320/390/768/1280 × 100/130 %; every slot is 48 px or more and named beside it', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const sam = await world.openPhone('Sam');
		await watchQuality(sam);
		await sam.goto('/you/name');
		await expect(field(sam)).toHaveValue('Sam');
		const failures: string[] = [];
		for (const [size, vp] of Object.entries(SIZES)) {
			await sam.setViewportSize(vp);
			for (const text of [100, 130] as const) {
				await sam.evaluate((big) => {
					if (big) document.documentElement.dataset.text = '130';
					else delete document.documentElement.dataset.text;
				}, text === 130);
				await sam.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
				const wide = size === 'w1280';
				const q = await quality(sam, {
					surface: wide ? 'wide' : 'phone',
					mainAction: SAVE,
					// A slot's ring fades in over motion.duration.tap, and quality reads its first frame (still
					// transparent); the ring is checked once settled below.
					skip: ['focus'],
					...(wide ? { encoreAllowed: [en.nav.brand] } : {})
				});
				if (q.length) failures.push(`${size} t${text}:\n${formatFailures(q)}`);
				const small = await slots(sam).evaluateAll(
					(bs) => bs.filter((b) => b.getBoundingClientRect().width < 48 || b.getBoundingClientRect().height < 48).length
				);
				if (small) failures.push(`${size} t${text}: ${small} slot buttons under 48 px`);
			}
		}
		expect(failures, failures.join('\n')).toEqual([]);
		// The focus ring on a slot that isn't picked, from the keyboard, once its fade is done.
		const pressed = await slots(sam).evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-pressed') === 'true'));
		const i = pressed.findIndex((p, n) => n > 0 && !p);
		const free = slots(sam).nth(i);
		await slots(sam)
			.nth(i - 1)
			.focus();
		await sam.keyboard.press('Tab');
		await expect(free).toBeFocused();
		await expect
			.poll(() => free.evaluate((b) => getComputedStyle(b).outlineColor))
			.not.toMatch(/rgba\(\d+, \d+, \d+, 0\)|transparent/);
		// Colour-with-a-name: each slot's colour is named in the text beside it, not only in its label.
		for (const name of en.join.colour.names)
			await expect(sam.getByRole('group', { name: 'Your colour' })).toContainText(name);
	});

	// The PR's frames: NAME_SHOTS=<dir> writes them; any other run skips this.
	test('frames: G-30 at 390 and 320', async ({ world }) => {
		const dir = process.env.NAME_SHOTS;
		test.skip(!dir, 'NAME_SHOTS unset');
		await world.openPhone('Priya');
		await world.openPhone('Theo');
		const sam = await world.openPhone('Sam');
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await sam.goto('/you/name');
			await expect(field(sam)).toHaveValue('Sam');
			await sam.screenshot({ path: `${dir}/g30-${width}.png` });
		}
		await field(sam).fill('theo');
		await sam.locator(SAVE).click();
		await expect(sam.getByRole('alert')).toBeVisible();
		await sam.screenshot({ path: `${dir}/g30-taken-320.png` });
	});
});
