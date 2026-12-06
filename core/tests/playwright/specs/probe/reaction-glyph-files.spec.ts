/*
 * THE REACTION PICTURES ARE FILES, NOT INLINE JS (#1551). The old Cheer tray's four (Clap, Love, On fire, Star) ship as hashed build assets the service
 * worker precaches, so: the TV's disc draws its picture on its first appearance (no pop-in), the src is a file and
 * not a data URL, and a phone with no network still has every picture from the cache.
 */
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { goOffline } from '../../world/actors';
import { burst, stage } from '../../world/reactions';
import type { Page } from '@playwright/test';

/** About three frames at 60 Hz: anything later than this is a visible pop-in. */
const FIRST_FRAMES_MS = 50;

type Glyph = { src: string; ms: number };

/** For every disc the TV mounts from now on: its img's src, and how long after the mount the picture was ready. */
async function watchGlyphs(tv: Page): Promise<void> {
	await tv.evaluate((q) => {
		const w = window as unknown as { __glyphs: { src: string; ms: number }[] };
		w.__glyphs = [];
		new MutationObserver((ms) => {
			for (const m of ms)
				for (const n of m.addedNodes) {
					if (!(n instanceof Element) || !n.matches(q)) continue;
					const img = n.querySelector('img');
					if (!img) continue;
					const at = performance.now();
					const done = () => w.__glyphs.push({ src: img.currentSrc || img.src, ms: performance.now() - at });
					if (img.complete && img.naturalWidth > 0) done();
					else img.addEventListener('load', done, { once: true });
				}
		}).observe(document.body, { childList: true, subtree: true });
	}, SEL.tvReaction);
}

async function readGlyphs(tv: Page, atLeast: number): Promise<Glyph[]> {
	await expect
		.poll(() => tv.evaluate(() => (window as unknown as { __glyphs: unknown[] }).__glyphs.length), { timeout: 15_000 })
		.toBeGreaterThanOrEqual(atLeast);
	return tv.evaluate(() => (window as unknown as { __glyphs: Glyph[] }).__glyphs);
}

test('a disc draws its picture on its first appearance, from a cached file', async ({ world }) => {
	test.setTimeout(180_000);
	const { worker, fans, tv } = await stage(world, 1);
	try {
		await watchGlyphs(tv);
		await burst(fans);
		const glyphs = await readGlyphs(tv, 1);
		for (const g of glyphs) {
			expect(g.src, 'a file, not a data URL').toMatch(/\/_app\/immutable\/assets\/\w+\.[\w-]+\.svg$/);
			expect(g.ms, `${g.src} drew ${g.ms.toFixed(0)} ms after its disc`).toBeLessThan(FIRST_FRAMES_MS);
		}
	} finally {
		await worker.stop();
	}
});

test("a TV's first visit, with no service worker and an empty cache, draws the first disc of each kind at once (#1557)", async ({
	world,
	browser
}) => {
	test.setTimeout(180_000);
	const { worker, fans, tv } = await stage(world, 1);
	try {
		// A fresh TV: its own context, so nothing is cached, and service workers blocked, so nothing gets precached.
		const ctx = await browser.newContext({
			viewport: { width: 1920, height: 1080 },
			baseURL: world.baseURL,
			serviceWorkers: 'block'
		});
		await ctx.addCookies(await tv.context().cookies());
		const fresh = await ctx.newPage();
		await fresh.goto(tv.url());
		await tv.close();
		await fresh.locator(SEL.tvConnected).waitFor({ state: 'attached' });
		// A real TV's network, not loopback: on loopback a fetch at the first cheer is fast enough to hide a pop-in.
		const cdp = await ctx.newCDPSession(fresh);
		await cdp.send('Network.enable');
		await cdp.send('Network.emulateNetworkConditions', {
			offline: false,
			latency: 200,
			downloadThroughput: 200_000,
			uploadThroughput: 200_000
		});
		await fresh.mouse.click(960, 540);
		await expect(fresh.locator(SEL.lyricsRow).first()).toBeAttached({ timeout: 25_000 });
		// A cheer comes a moment after the song is on, not in the same frame as the lane mounting.
		await fresh.waitForTimeout(1_000);
		await watchGlyphs(fresh);
		// One tap of each of the old tray's four, a beat apart, so each kind's FIRST disc is the one measured. From the
		// drawer's song card (G-27): Clap is on it, the other three behind More reactions.
		const fan = fans[0]!;
		await fan.locator('[data-region="nowbar"] .open').click();
		const rx = fan.locator('[data-region="reactions"]');
		await expect(rx.getByRole('button', { name: /^Clap for / })).toBeVisible({ timeout: 10_000 });
		const toggle = rx.locator('[aria-expanded]');
		if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
		for (const label of ['Clap', 'Love', 'On fire', 'Star']) {
			await rx.getByRole('button', { name: new RegExp(`^${label} for `) }).click();
			await fresh.waitForTimeout(1_000);
		}
		const first = new Map<string, number>();
		for (const g of await readGlyphs(fresh, 4)) if (!first.has(g.src)) first.set(g.src, g.ms);
		expect(first.size, 'all four kinds appeared').toBe(4);
		for (const [src, ms] of first)
			expect(ms, `${src}'s first disc drew ${ms.toFixed(0)} ms after it appeared`).toBeLessThan(FIRST_FRAMES_MS);
		await ctx.close();
	} finally {
		await worker.stop();
	}
});

test('with no network, a phone still has every reaction picture from the service worker cache', async ({ world }) => {
	test.setTimeout(120_000);
	const phone = await world.openPhone('Offline fan');
	await phone.evaluate(() => navigator.serviceWorker.ready);
	await phone.reload();
	await expect.poll(() => phone.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
	// The four tray pictures, as the page imports them: read from the service worker's precache list.
	const urls = await phone.evaluate(async () => {
		const keys = await Promise.all((await caches.keys()).map(async (k) => (await caches.open(k)).keys()));
		return keys
			.flat()
			.map((r) => r.url)
			.filter((u) => /\/assets\/(clap|fire|heart|sparkles)\.[\w-]+\.svg$/.test(u));
	});
	expect(urls, 'the four pictures are precached').toHaveLength(4);
	await goOffline(phone);
	const drawn = await phone.evaluate(
		(list) =>
			Promise.all(
				list.map(
					(u) =>
						new Promise<number>((resolve) => {
							const img = new Image();
							img.onload = () => resolve(img.naturalWidth);
							img.onerror = () => resolve(0);
							img.src = u;
						})
				)
			),
		urls
	);
	expect(
		drawn.every((w) => w > 0),
		'every picture loads offline'
	).toBe(true);
});
