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
	await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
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
