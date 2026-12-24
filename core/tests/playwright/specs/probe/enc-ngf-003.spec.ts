// ENC-NGF-003 in the /components/enc gallery: a row pushes its page, and Back (the chevron or the browser's) returns
// the page under with its scroll kept and focus on the row (AT-F-04); with Reduce motion the move cross-fades with no
// slide (AT-F-05). axe (QA-09) runs over the section in the `component` project.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

/** The view transition's old and new images, each with the transforms its animation runs through. */
interface Shot {
	pseudo: string;
	transforms: (string | null)[];
}
declare global {
	interface Window {
		__pushShots?: Shot[];
	}
}

async function open(page: Page, reduceMotion: boolean) {
	await page.addInitScript(() => {
		const start = document.startViewTransition?.bind(document);
		if (!start) return;
		document.startViewTransition = ((cb: ViewTransitionUpdateCallback) => {
			const vt = start(cb);
			void vt.ready.then(() => {
				window.__pushShots = document
					.getAnimations()
					.map((a) => a.effect as KeyframeEffect | null)
					.filter((e) => !!e?.pseudoElement && /::view-transition-(old|new)/.test(e.pseudoElement))
					.map((e) => ({
						pseudo: e!.pseudoElement!,
						transforms: e!.getKeyframes().map((k) => (k.transform as string | undefined) ?? null)
					}));
			});
			return vt;
		}) as typeof document.startViewTransition;
	});
	await page.setViewportSize({ width: 390, height: 844 });
	const q = frameQuery({ frame: 'phone', phase: 'peak', reduceMotion, section: 'NGF-003' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('section#NGF-003').waitFor();
}

const row = (page: Page, name: string) => page.locator('[data-state="push"] a', { hasText: name });

/** Scroll the list's 10th row into view, push its page from the keyboard, and land on the page's title. */
async function pushPurpleRain(page: Page): Promise<number> {
	await row(page, 'Purple Rain').scrollIntoViewIfNeeded();
	await page.evaluate(() => window.scrollBy(0, 120));
	const y = await page.evaluate(() => window.scrollY);
	expect(y).toBeGreaterThan(0);
	await row(page, 'Purple Rain').focus();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/push=p10/);
	await expect(page.getByRole('heading', { level: 1, name: 'Purple Rain' })).toBeFocused();
	return y;
}

for (const how of ['the chevron', 'the browser'] as const)
	test(`AT-F-04: Back by ${how} returns the page under, its scroll kept and focus on the row`, async ({ page }) => {
		await open(page, true);
		const y = await pushPurpleRain(page);
		if (how === 'the chevron') await page.getByRole('button', { name: 'Back' }).click();
		else await page.goBack();
		await expect(page).not.toHaveURL(/push=/);
		await expect(row(page, 'Purple Rain')).toBeFocused();
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(y, 0);
	});

test('AT-F-05: with Reduce motion a push cross-fades, with no slide', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'view transitions');
	await open(page, true);
	await pushPurpleRain(page);
	const shots = await page.evaluate(() => window.__pushShots ?? []);
	expect(shots.map((s) => s.pseudo)).toContain('::view-transition-new(enc-push-page)');
	const slides = shots.filter((s) => s.transforms.some((t) => t && t !== 'none')).map((s) => s.pseudo);
	expect(slides).toEqual([]);
});

test('NGF-003: with motion on, the page slides in and the page under moves left', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'view transitions');
	await open(page, false);
	await pushPurpleRain(page);
	const shots = await page.evaluate(() => window.__pushShots ?? []);
	const of = (pseudo: string) => shots.find((s) => s.pseudo === pseudo)?.transforms ?? [];
	// motion.push.distance is 0.3 of the width.
	expect(of('::view-transition-new(enc-push-page)')[0]).toBe('translateX(100%)');
	expect(of('::view-transition-old(root)').at(-1)).toBe('translateX(-30%)');
});
