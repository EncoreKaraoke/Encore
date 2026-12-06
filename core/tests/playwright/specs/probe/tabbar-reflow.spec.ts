// C1 TabBar at 320 CSS px and 200 % text (p15-phone-reflow's conditions, SC 1.4.10): each label stays inside its own
// third. A one-word label wider than its column wraps there; it never spills onto the next tab's label.
import { test, expect } from '../../world/fixtures';

test('the tab bar at 320 × 200 %: each label stays inside its own column', async ({ world }) => {
	const page = await world.openPhone('Maya');
	await page.setViewportSize({ width: 320, height: 480 });
	await page.goto('/');
	await expect(page.locator('[data-region="nav"] a')).toHaveCount(3);
	// The root font-size doubled, as p15 does: zoom would scale the viewport too.
	await page.evaluate(() => document.documentElement.style.setProperty('font-size', '32px'));
	await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('32px');
	const tabs = await page.evaluate(async () => {
		await document.fonts.ready;
		const range = document.createRange();
		return [...document.querySelectorAll('[data-region="nav"] a')].map((a) => {
			range.selectNodeContents(a.querySelector('span')!);
			const text = range.getBoundingClientRect();
			const box = a.getBoundingClientRect();
			return { label: a.textContent?.trim(), box: [box.left, box.right], text: [text.left, text.right] };
		});
	});
	for (const t of tabs) {
		expect(t.text[0], `${t.label}: its text starts inside its tab`).toBeGreaterThanOrEqual(t.box[0] - 0.5);
		expect(t.text[1], `${t.label}: its text ends inside its tab`).toBeLessThanOrEqual(t.box[1] + 0.5);
	}
});
