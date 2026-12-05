// ENC-TVF-006 (TV-37 to TV-40, TVS-30 to TVS-33): the new TV's focus rule at /tv?ui=next, previewed, on a real build.
// T-07, the one screen with a control, has its own focus tests (T-07.spec.ts); its < 50 ms gate is ENC-TVP-010's.
import { test, expect } from '../../world/fixtures';
import { tvBudget, TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const FOCUSABLE = 'a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])';

test('TVS-33, TVS-31: a screen with no control has no focusable; D-pad and OK leave body focused; Back is the page’s own', async ({
	world,
	browser
}) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	try {
		const page = await ctx.newPage();
		await page.addInitScript(soundOn);
		await page.goto('/tv?ui=next');
		const scene = page.locator('[data-ui="enc-tv"]');
		await expect(scene).toHaveAttribute('data-screen', /^T-\d\d$/);
		expect(await page.locator(`[data-tv-root] :is(${FOCUSABLE})`).count()).toBe(0);
		for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']) {
			await page.keyboard.press(key);
			expect(await page.evaluate(() => document.activeElement === document.body), key).toBe(true);
		}
		// Back and Escape are never handled: nothing prevents them, and the page doesn't navigate itself.
		const prevented = await page.evaluate(() => {
			const seen: boolean[] = [];
			const probe = (e: KeyboardEvent) => queueMicrotask(() => seen.push(e.defaultPrevented));
			document.addEventListener('keydown', probe);
			for (const key of ['Escape', 'GoBack', 'BrowserBack'])
				document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
			return new Promise<boolean[]>((r) => setTimeout(() => r(seen), 0));
		});
		expect(prevented).toEqual([false, false, false]);
		expect(new URL(page.url()).pathname).toBe('/tv');
		expect(await tvBudget(page)).toEqual([]);
	} finally {
		await ctx.close();
	}
});

test('TV-39: the focus ring is the rice outline in rem, about 3 px at 960 × 540, with a 3 px offset', async ({
	world,
	browser
}) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	try {
		const page = await ctx.newPage();
		await page.addInitScript(soundOn);
		await page.goto('/tv?ui=next');
		await expect(page.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-screen', /^T-\d\d$/);
		// A stand-in control in the scene, focused by keyboard so :focus-visible applies; removed after.
		const ring = await page.evaluate(() => {
			const b = document.createElement('button');
			b.textContent = 'x';
			document.querySelector('[data-ui="enc-tv"]')!.append(b);
			b.focus({ focusVisible: true } as FocusOptions);
			const s = getComputedStyle(b);
			const out = { width: s.outlineWidth, style: s.outlineStyle, offset: s.outlineOffset, color: s.outlineColor };
			b.remove();
			return out;
		});
		// 0.1875rem: about 3 px at 960 × 540. Chrome floors an outline's width to whole px, so 2 or 3.
		expect(ring.style).toBe('solid');
		expect(parseFloat(ring.width)).toBeGreaterThanOrEqual(2);
		expect(parseFloat(ring.width)).toBeLessThanOrEqual(3);
		expect(parseFloat(ring.offset)).toBeCloseTo(3, 0);
		const rice = await page.evaluate(() =>
			getComputedStyle(document.querySelector('[data-tv-root]')!).getPropertyValue('color')
		);
		expect(ring.color).toBe(rice);
		// TVS-30: the removed control left focus on body.
		expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
	} finally {
		await ctx.close();
	}
});
