// ENC-NGW-008 (wide.md spot-cheers) on an ENCORE_FIXTURES=1 build: on the canvas the Cheers picker is a centre page
// with the centre pages' Back and title; Back is Now in place. `theo&host=none`: Theo's Mr Brightside on stage.
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const PICKER = '[data-region="cheers-picker"]';

for (const [w, h] of [
	[1180, 820],
	[820, 1180]
] as const)
	test(`spot-cheers: at ${w}×${h} Now's More cheers is a centre page; Back is Now`, async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.setViewportSize({ width: w, height: h });
		await page.goto('/?at=theo&host=none');
		await page.getByRole('button', { name: 'Mr Brightside. Open Now' }).click({ timeout: 15_000 });
		const nowv = page.locator('[data-region="now-in-place"]');
		await nowv.getByRole('button', { name: en.cheer.moreCheers }).click();
		await expect(page).toHaveURL(/\/now\/cheers$/);
		await expect(page.locator('[data-centre-page]')).toBeVisible();
		await expect(page.locator('[data-region="push-head"] h1')).toHaveText(en.cheer.pickerTitle);
		await expect(page.locator(PICKER).getByRole('button', { name: en.cheer.sendEmoji('🎉') })).toBeEnabled();
		await expect(page).toHaveScreenshot(`cheers-${w}x${h}.png`, { animations: 'disabled' });
		await page.locator('[data-region="push-head"]').getByRole('button', { name: en.nav.back }).click();
		await expect(nowv).toBeVisible();
	});
