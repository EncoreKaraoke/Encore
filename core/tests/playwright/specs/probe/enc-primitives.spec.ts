// ENC-DS-008 (02 §7 deviation 4): a closed Dialog is unmounted, never hidden. On the dev-only primitives story.
import { test, expect } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/primitives');
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page: _page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
});

const DIALOG_NODES = '[data-slot="dialog-content"], [data-slot="dialog-overlay"], [role="dialog"]';

test('a closed Dialog leaves no node in the DOM, before opening and after closing', async ({ page }) => {
	await gallery.open(page, '/components/primitives', '[data-testid="dialog-open"]');
	await expect(page.locator(DIALOG_NODES)).toHaveCount(0);

	await page.getByTestId('dialog-open').click();
	await expect(page.getByRole('dialog')).toBeVisible();
	await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCount(1);

	await page.keyboard.press('Escape');
	await expect(page.locator(DIALOG_NODES)).toHaveCount(0);

	await page.getByTestId('dialog-open').click();
	await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).first().click();
	await expect(page.locator(DIALOG_NODES)).toHaveCount(0);
});

// #2272 (02 §7 deviation 1): the dialog and its overlay fade at motion.ms('ui'), opacity and translate only, and
// the close keeps the node until that transition ends. Under reduced motion both are instant. The story passes the
// content its own style with a 5s duration: the caller's style is kept and the motion duration still wins.
const motionOf = (page: import('@playwright/test').Page) =>
	page.locator('[data-slot="dialog-content"], [data-slot="dialog-overlay"]').evaluateAll((els) =>
		els.map((el) => {
			const s = getComputedStyle(el);
			return { slot: el.getAttribute('data-slot'), duration: s.transitionDuration, props: s.transitionProperty };
		})
	);
const callerStyleKept = (page: import('@playwright/test').Page) =>
	page
		.locator('[data-slot="dialog-content"]')
		.evaluate((el) => getComputedStyle(el).getPropertyValue('--story-probe').trim());

test('the Dialog fades in and out at motion.ms(ui), opacity and translate only', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await gallery.open(page, '/components/primitives', '[data-testid="dialog-open"]');
	await page.getByTestId('dialog-open').click();
	await expect(page.getByRole('dialog')).toBeVisible();
	expect((await motionOf(page)).sort((a, b) => a.slot!.localeCompare(b.slot!))).toEqual([
		{ slot: 'dialog-content', duration: '0.32s', props: 'opacity, translate' },
		{ slot: 'dialog-overlay', duration: '0.32s', props: 'opacity' }
	]);
	expect(await callerStyleKept(page), "the caller's own style survives the merge").toBe('1');
	await expect(page.locator('[data-slot="dialog-content"]')).not.toHaveAttribute('data-starting-style');

	await page.keyboard.press('Escape');
	// Mid-close: still mounted, marked as ending, so the fade-out is visible.
	await expect(page.locator('[data-slot="dialog-content"][data-ending-style]')).toHaveCount(1);
	await expect(page.locator(DIALOG_NODES)).toHaveCount(0);
});

test('with reduced motion the Dialog opens and closes instantly and leaves no node', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await gallery.open(page, '/components/primitives', '[data-testid="dialog-open"]');
	await page.getByTestId('dialog-open').click();
	await expect(page.getByRole('dialog')).toBeVisible();
	for (const m of await motionOf(page)) expect(m.duration, m.slot ?? '').toBe('0s');
	expect(await callerStyleKept(page)).toBe('1');

	await page.keyboard.press('Escape');
	await expect(page.locator(DIALOG_NODES)).toHaveCount(0);
});

test("with the app's own Reduce motion switch the Dialog is instant too", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await gallery.open(page, '/components/primitives', '[data-testid="dialog-open"]');
	await page.evaluate(() => (document.documentElement.dataset.motion = 'reduce'));
	await page.getByTestId('dialog-open').click();
	await expect(page.getByRole('dialog')).toBeVisible();
	for (const m of await motionOf(page)) expect(m.duration, m.slot ?? '').toBe('0s');
	expect(await callerStyleKept(page)).toBe('1');

	await page.keyboard.press('Escape');
	await expect(page.locator(DIALOG_NODES)).toHaveCount(0);
});

test('the patched primitives paint no shadow and run no animation', async ({ page }) => {
	await gallery.open(page, '/components/primitives', '[data-testid="dialog-open"]');
	await page.getByTestId('dialog-open').click();
	await expect(page.getByRole('dialog')).toBeVisible();
	const styles = await page
		.locator('[data-slot^="dialog-"], [data-slot^="toggle-group"], [data-slot^="input-otp"]')
		.evaluateAll((els) =>
			els.map((el) => {
				const s = getComputedStyle(el);
				return {
					slot: el.getAttribute('data-slot'),
					shadow: s.boxShadow,
					anim: s.animationName,
					blur: s.backdropFilter
				};
			})
		);
	expect(styles.length).toBeGreaterThan(5);
	for (const s of styles) expect(s, s.slot ?? '').toMatchObject({ shadow: 'none', anim: 'none', blur: 'none' });
});
