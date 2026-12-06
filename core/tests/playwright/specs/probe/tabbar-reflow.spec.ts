// C1 TabBar with the text scaled up (SC 1.4.10): each label stays inside its own tab. A one-word label wider than its
// tab wraps there; it never spills onto the next tab's label, nor past the rail.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

/** Each tab's box and its label's text box, read after the fonts load. */
const tabs = (page: Page) =>
	page.evaluate(async () => {
		await document.fonts.ready;
		const range = document.createRange();
		return [...document.querySelectorAll('[data-region="nav"] a')].map((a) => {
			range.selectNodeContents(a.querySelector('span')!);
			const text = range.getBoundingClientRect();
			const box = a.getBoundingClientRect();
			return { label: a.textContent?.trim(), box: [box.left, box.right], text: [text.left, text.right] };
		});
	});

async function labelsInside(page: Page): Promise<void> {
	const read = await tabs(page);
	expect(read).toHaveLength(3);
	for (const t of read) {
		expect(t.text[0], `${t.label}: its text starts inside its tab`).toBeGreaterThanOrEqual(t.box[0] - 0.5);
		expect(t.text[1], `${t.label}: its text ends inside its tab`).toBeLessThanOrEqual(t.box[1] + 0.5);
	}
}

test('the tab bar at 320 × 200 %: each label stays inside its own column', async ({ world }) => {
	const page = await world.openPhone('Maya');
	await page.setViewportSize({ width: 320, height: 480 });
	await page.goto('/');
	await expect(page.locator('[data-region="nav"] a')).toHaveCount(3);
	// The root font-size doubled, as p15 does: zoom would scale the viewport too.
	await page.evaluate(() => document.documentElement.style.setProperty('font-size', '32px'));
	await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('32px');
	await labelsInside(page);
});

test('the icon rail at 1024 × 130 %: each label stays inside the rail', async ({ world }) => {
	const page = await world.openPhone('Maya');
	await page.setViewportSize({ width: 1024, height: 768 });
	await page.goto('/');
	const nav = page.locator('[data-region="nav"]');
	await expect(nav.locator('a')).toHaveCount(3);
	// The device text setting, as the app applies it.
	await page.evaluate(() => document.documentElement.setAttribute('data-text', '130'));
	await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).not.toBe('16px');
	// 64–80em is the icon rail: the bar stands on the left, the tabs one above the other.
	await expect(nav).toHaveCSS('flex-direction', 'column');
	await labelsInside(page);
});
