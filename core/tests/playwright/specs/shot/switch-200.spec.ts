// THE SWITCH AT 200% TEXT (#1664): the thumb stays inside its track, off and on, at 390 and 320. A rem-sized thumb
// doubled with the text and ran past the px track. The party scope's switches, toggled as the host (the old You page's
// Keep my nights went with ENC-YOU-090).
import { test, expect } from '../../world/fixtures';
import type { Page } from '@playwright/test';

/** Each switch's thumb overrun past its track, in px (0 when it sits inside). */
const overrun = (page: Page) =>
	page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>('[role="switch"]')].map((s) => {
			const track = s.getBoundingClientRect();
			const thumb = s.querySelector<HTMLElement>('[data-slot="switch-thumb"]')!.getBoundingClientRect();
			const past = [
				track.left - thumb.left,
				thumb.right - track.right,
				track.top - thumb.top,
				thumb.bottom - track.bottom
			];
			return Math.max(0, ...past);
		})
	);

for (const width of [390, 320]) {
	test(`${width} at 200% text: every switch's thumb stays inside its track, off and on`, async ({
		world
	}, testInfo) => {
		const theo = await world.openPhone('Theo');
		await world.becomeHost(theo);
		await theo.setViewportSize({ width, height: 844 });
		await theo.goto('/settings');
		await theo.addStyleTag({ content: 'html { font-size: 200% !important; }' });
		const nights = theo.locator('#tv-chorus');
		await expect(nights).toBeVisible();
		for (const state of ['before', 'toggled']) {
			if (state === 'toggled') {
				const was = await nights.getAttribute('aria-checked');
				await nights.click();
				await expect(nights).not.toHaveAttribute('aria-checked', was ?? '');
			}
			// In view, so a failure's frame shows it, and past the thumb's transform transition, so the read is where it rests.
			await nights.scrollIntoViewIfNeeded();
			await theo.waitForTimeout(400);
			const over = await overrun(theo);
			expect(over.length, 'no switch on the page').toBeGreaterThan(0);
			expect(Math.max(...over), `${state}: a thumb runs past its track by`).toBeLessThanOrEqual(0.5);
			const path = testInfo.outputPath(`switch-${width}-200-${state}.png`);
			await theo.screenshot({ path });
			await testInfo.attach(`switch-${width}-200-${state}.png`, { path, contentType: 'image/png' });
		}
	});
}
