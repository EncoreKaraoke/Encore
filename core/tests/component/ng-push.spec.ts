// ENC-NGF-003 on the gallery's /components/push (next-gen shell.md, Pushed pages): a long list whose rows push a page.
// AT-F-04: Back, the chevron or the browser's, brings the list back where it was scrolled, with focus on the row that
// pushed. The push slides (the new page over, the old one under) and Back slides them the other way, and the story's
// dock, the real tab bar, stays put through both. AT-F-05: under Reduce motion it cross-fades, with no slide.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';

test.describe.configure({ mode: 'default' });

const UNDER = '[data-region="push-under"]';
const TITLE = '[data-region="push-page"] h1';

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/push');
	const context = await browser.newContext();
	// Both routes once, so vite's first-visit reload (gallery.ts) is spent before a test's client-side push.
	const page = await context.newPage();
	await gallery.open(page, '/components/push', UNDER);
	await gallery.open(page, '/components/push/1', TITLE);
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, motion: 'reduce' | 'no-preference'): Promise<void> {
	await page.emulateMedia({ reducedMotion: motion });
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`${gallery.baseURL}/components/push`);
	// Hydrated: vite dev hydrates late, and a click before it is a full load, no push.
	await page.locator(`${UNDER}[data-hydrated]`).waitFor();
}

/** Every frame from now: the root's move and the running animations on the transition's two pages. */
const record = (page: Page) =>
	page.evaluate(() => {
		const log: string[] = [];
		(window as unknown as { pushLog: string[] }).pushLog = log;
		const t0 = performance.now();
		const tick = () => {
			const names = document
				.getAnimations()
				.map((a) => {
					const fx = a.effect as KeyframeEffect | null;
					return `${fx?.pseudoElement ?? ''}:${(a as CSSAnimation).animationName ?? ''}`;
				})
				.filter((s) => s.startsWith('::view-transition'));
			log.push(`${document.documentElement.dataset.push ?? '-'} ${names.sort().join(' ')}`);
			if (performance.now() - t0 < 1500) requestAnimationFrame(tick);
		};
		tick();
	});
const recorded = (page: Page) => page.evaluate(() => (window as unknown as { pushLog: string[] }).pushLog);
/** Whether one recorded frame ran `move` with these animations on the new and the old page. */
const saw = async (page: Page, move: string, onNew: string, onOld: string) =>
	(await recorded(page)).some(
		(f) =>
			f.startsWith(`${move} `) &&
			f.includes(`::view-transition-new(root):${onNew}`) &&
			f.includes(`::view-transition-old(root):${onOld}`)
	);

for (const by of ['chevron', 'browser'] as const)
	test(`AT-F-04: Back by the ${by} returns the list where it was, focus on the row that pushed`, async ({ page }) => {
		await open(page, 'no-preference');
		const row = page.locator(UNDER).getByRole('link', { name: 'Song 30', exact: true });
		await row.scrollIntoViewIfNeeded();
		const y = await page.evaluate(() => scrollY);
		expect(y, 'the list scrolled').toBeGreaterThan(300);

		await record(page);
		await row.click();
		await expect(page.locator(TITLE)).toHaveText('Song 30');
		await expect(page.locator(TITLE)).toBeFocused();
		await expect.poll(() => saw(page, 'in', 'enc-push-over', 'enc-push-under')).toBe(true);

		await record(page);
		if (by === 'chevron') await page.getByRole('button', { name: 'Back', exact: true }).click();
		else await page.goBack();
		await expect(row).toBeFocused();
		await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
		await expect.poll(() => saw(page, 'out', 'enc-push-back', 'enc-push-off')).toBe(true);
	});

test('the tab bar stays put through a push and Back, while the page slides', async ({ page }) => {
	await open(page, 'no-preference');
	// Slowed, so a still lands mid-move.
	await page.addStyleTag({
		content:
			'html[data-push]::view-transition-old(root), html[data-push]::view-transition-new(root) { animation-duration: 4s !important; }'
	});
	const dock = page.locator('.enc-shell-dock');
	await expect(dock.getByRole('link', { name: 'Discover' })).toBeVisible();
	const box = (await dock.boundingBox())!;
	const shot = () => page.screenshot({ clip: box });
	const above = { ...box, y: box.y - box.height };
	const still = await shot();
	const pageStill = await page.screenshot({ clip: above });

	for (const [go, move, onNew, onOld] of [
		[
			() => page.locator(UNDER).getByRole('link', { name: 'Song 3', exact: true }).click(),
			'in',
			'enc-push-over',
			'enc-push-under'
		],
		[() => page.goBack(), 'out', 'enc-push-back', 'enc-push-off']
	] as const) {
		await record(page);
		await go();
		await expect.poll(() => saw(page, move, onNew, onOld)).toBe(true);
		expect(await page.evaluate(() => document.documentElement.dataset.push), 'mid-move').toBe(move);
		expect((await dock.boundingBox())!, `the dock's box (${move})`).toEqual(box);
		expect(await shot(), `the tab bar's pixels (${move})`).toEqual(still);
		expect(await page.screenshot({ clip: above }), `the page above it moves (${move})`).not.toEqual(pageStill);
		await expect.poll(() => page.evaluate(() => document.documentElement.dataset.push ?? '-')).toBe('-');
	}
});

test('AT-F-05: under Reduce motion a push cross-fades, with no slide', async ({ page }) => {
	await open(page, 'reduce');
	await record(page);
	await page.locator(UNDER).getByRole('link', { name: 'Song 3', exact: true }).click();
	await expect(page.locator(TITLE)).toHaveText('Song 3');
	await expect.poll(() => saw(page, 'fade', 'enc-push-fade-in', 'enc-push-fade-out')).toBe(true);
	const log = (await recorded(page)).join('\n');
	expect(log, 'no slide').not.toMatch(/enc-push-(over|under|off|back)/);
});
