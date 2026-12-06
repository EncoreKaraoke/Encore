/*
 * NO POP-IN FOR A REACTION'S PICTURE (#1551, #1557). The phone's four reaction pictures (Clap, Love, On fire, Star)
 * ship as hashed build assets the service worker precaches, so a phone with no network still has every one. The new
 * TV's cheer chip (#2154, stage/CheerChip.svelte) draws its icon inline, so it has its picture in the frame it mounts,
 * even on a TV's first visit with no service worker and a slow network: nothing to fetch, nothing to wait for.
 */
import { test, expect } from '../../world/fixtures';
import { goOffline } from '../../world/actors';
import { CHEER_CHIP, TV_ROW, TV_UP, burst, stage } from '../../world/reactions';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

type Chip = { kind: string | null; imgs: number; paths: number };

/** For every chip the lane flies from now on, what it held the moment it mounted. */
async function watchChips(tv: Page): Promise<void> {
	await tv.evaluate((q) => {
		const w = window as unknown as { __chips: Chip[] };
		w.__chips = [];
		new MutationObserver((ms) => {
			for (const m of ms)
				for (const n of m.addedNodes) {
					if (!(n instanceof Element) || !n.matches(q)) continue;
					const kind = n.getAttribute('data-cheer');
					const paths = n.querySelectorAll('.icon svg *').length;
					w.__chips.push({ kind, imgs: n.querySelectorAll('img').length, paths });
				}
		}).observe(document.body, { childList: true, subtree: true });
	}, CHEER_CHIP);
}

test("a TV's first visit, with no service worker and a slow network, has each chip's picture as it mounts (#1557)", async ({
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
		await fresh.locator(TV_UP).waitFor({ state: 'attached' });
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
		await expect(fresh.locator(TV_ROW).first()).toBeAttached({ timeout: 25_000 });
		// A cheer comes a moment after the song is on, not in the same frame as the lane mounting.
		await fresh.waitForTimeout(1_000);
		await watchChips(fresh);
		const fetched: string[] = [];
		fresh.on('request', (r) => {
			if (/\.svg(\?|$)/.test(r.url())) fetched.push(r.url());
		});
		await burst(fans);
		await expect
			.poll(() => fresh.evaluate(() => (window as unknown as { __chips: unknown[] }).__chips.length), {
				timeout: 15_000
			})
			.toBeGreaterThanOrEqual(1);
		const chips = await fresh.evaluate(() => (window as unknown as { __chips: Chip[] }).__chips);
		for (const c of chips) {
			expect(c.kind, 'a chip names its reaction').toMatch(/^(clap|love|fire|star)$/);
			expect(c.imgs, `a ${c.kind} chip has no picture to load`).toBe(0);
			expect(c.paths, `a ${c.kind} chip mounts with its icon drawn`).toBeGreaterThan(0);
		}
		expect(fetched, 'no picture was fetched for a chip').toEqual([]);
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
