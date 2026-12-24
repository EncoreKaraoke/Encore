/*
 * NO POP-IN FOR A REACTION'S PICTURE (#1551, #1557). The phone's four reaction keys (Clap, Love, On fire, Star) draw
 * their icons inline (cheer/ReactionsAccordion.svelte), so a phone with no network still shows every one. The new
 * TV's header cheer (#6055, reacts/TvReacts.svelte) draws its icon inline, so it has its picture in the frame it mounts,
 * even on a TV's first visit with no service worker and a slow network: nothing to fetch, nothing to wait for.
 */
import { test, expect } from '../../world/fixtures';
import { goOffline } from '../../world/actors';
import { TV_ROW, TV_UP, burst, stage } from '../../world/reactions';
import type { Page } from '@playwright/test';

type Chip = { kind: string | null; imgs: number; paths: number };
/** A cheer in the header's middle column (TvReacts, #6055). */
const TV_CHEER = '[data-tv-header] [data-slot="cheers"] .cheer';

/** For every cheer the header's column shows from now on, what it held the moment it mounted. */
async function watchChips(tv: Page): Promise<void> {
	await tv.evaluate((q) => {
		const w = window as unknown as { __chips: Chip[] };
		w.__chips = [];
		new MutationObserver((ms) => {
			for (const m of ms)
				for (const n of m.addedNodes) {
					const c = n instanceof Element ? (n.matches(q) ? n : n.querySelector(q)) : null;
					if (!c) continue;
					const kind = c.querySelector('.i')?.className.match(/\bk-(\S+)/)?.[1] ?? null;
					const paths = c.querySelectorAll('.i svg *').length;
					w.__chips.push({ kind, imgs: c.querySelectorAll('img').length, paths });
				}
		}).observe(document.body, { childList: true, subtree: true });
	}, TV_CHEER);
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
		// A cheer comes a moment after the song is on, not in the same frame as the header mounting.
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

test('with no network, a phone still draws every reaction picture on its card', async ({ world }) => {
	test.setTimeout(120_000);
	const { worker, fans } = await stage(world, 1);
	try {
		const fan = fans[0];
		const fetched: string[] = [];
		fan.on('request', (r) => {
			if (/\.svg(\?|$)/.test(r.url())) fetched.push(r.url());
		});
		await fan.locator('[data-region="nowbar"] .open').click();
		const rx = fan.locator('[data-region="reactions"]');
		await rx.locator('.rxmore').click();
		await expect(rx.locator('[data-rx="star"]')).toBeVisible({ timeout: 10_000 });
		await goOffline(fan);
		// Offline the keys stay, disabled (G-27-AT-12): each still shows its icon, drawn inline, with no file to load.
		await expect(rx.locator('[data-rx="clap"]')).toBeDisabled({ timeout: 6_000 });
		for (const kind of ['clap', 'love', 'fire', 'star']) {
			const key = rx.locator(`[data-rx="${kind}"]`);
			expect(await key.locator('img').count(), `the ${kind} key has a picture to load`).toBe(0);
			expect(await key.locator('svg *').count(), `the ${kind} key has no icon drawn`).toBeGreaterThan(0);
		}
		expect(fetched, 'a reaction picture was fetched').toEqual([]);
	} finally {
		await worker.stop();
	}
});
