// THE CHEER PICKER (#1467): the tray with More and the sheet with every reaction, at 390x844 and 320x568, and the
// TV drawing a sheet-only cheer. Evidence for the PR; `probe/cheer-picker` holds the rules.
// `PICKER_SHOTS_OUT=<dir>` writes the PNGs there.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { stage } from '../../world/reactions';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

test('the cheer tray, the More sheet, and the TV', async ({ world }, testInfo) => {
	const out = process.env.PICKER_SHOTS_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	const { worker, fans, tv } = await stage(world, 1);
	try {
		const fan = fans[0]!;
		const sheet = fan.locator('dialog.sheet');
		for (const [w, h] of [
			[390, 844],
			[320, 568]
		]) {
			await fan.setViewportSize({ width: w, height: h });
			await fan.emulateMedia({ reducedMotion: 'reduce' });
			if (!(await fan.locator('.cheers').count())) await fan.locator(SEL.npCheerKey).click();
			await expect(fan.locator(SEL.npCheer)).toHaveCount(4);
			await fan.screenshot({ path: join(out, `phone-tray-${w}.png`) });
			await fan.locator('.cheers .more').click();
			await expect.poll(() => sheet.locator('.cheer img').count(), { timeout: 10_000 }).toBe(16);
			await fan.screenshot({ path: join(out, `phone-sheet-${w}.png`) });
			await fan.keyboard.press('Escape');
			await expect(sheet).toHaveCount(0);
		}
		await fan.locator(SEL.npCheerKey).click();
		await fan.locator('.cheers .more').click();
		for (const name of ['Party', 'Crown', 'Mic drop']) await sheet.getByRole('button', { name, exact: true }).click();
		await expect(tv.locator(`${SEL.tvReaction} img[src*="party"]`)).toBeAttached({ timeout: 10_000 });
		await tv.waitForTimeout(900);
		await tv.screenshot({ path: join(out, 'tv-sheet-cheers-1080.png') });
	} finally {
		await worker.stop();
	}
});
