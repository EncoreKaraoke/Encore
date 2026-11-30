/*
 * THE REACTION PICTURES ARE FILES, NOT INLINE JS (#1551). The tray's four ship as hashed build assets the service
 * worker precaches, so: the TV's disc draws its picture on its first appearance (no pop-in), the src is a file and
 * not a data URL, and a phone with no network still has every picture from the cache.
 */
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { goOffline } from '../../world/actors';
import { burst, stage } from '../../world/reactions';

/** About three frames at 60 Hz: anything later than this is a visible pop-in. */
const FIRST_FRAMES_MS = 50;

test('a disc draws its picture on its first appearance, from a cached file', async ({ world }) => {
	test.setTimeout(180_000);
	const { worker, fans, tv } = await stage(world, 1);
	try {
		// For every disc the TV mounts: its img's src, and how long after the mount the picture was ready.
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
		await burst(fans);
		await expect
			.poll(() => tv.evaluate(() => (window as unknown as { __glyphs: unknown[] }).__glyphs.length), {
				timeout: 15_000
			})
			.toBeGreaterThan(0);
		const glyphs = await tv.evaluate(() => (window as unknown as { __glyphs: { src: string; ms: number }[] }).__glyphs);
		for (const g of glyphs) {
			expect(g.src, 'a file, not a data URL').toMatch(/\/_app\/immutable\/assets\/\w+\.[\w-]+\.svg$/);
			expect(g.ms, `${g.src} drew ${g.ms.toFixed(0)} ms after its disc`).toBeLessThan(FIRST_FRAMES_MS);
		}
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
			.filter((u) => /\/assets\/(clap|fire|laugh|heart)\.[\w-]+\.svg$/.test(u));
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
