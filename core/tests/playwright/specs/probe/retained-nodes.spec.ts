// #5290, #5291: a phone that sings turn after turn holds no more of the pages it left. After a forced GC, its
// retained Nodes after 10 own turns of 8 s songs stay within a budget of where they stood after its first one.
// Each turn, Bo sings first, so Ana's Add on Search shows a toast and mounts sonner's Toaster in the (client) layout;
// her song's You're up banner then takes her to Now (#5906), which drops the Now bar, and her next Add takes her back.
// Before #5290's fix each trip kept what it left, through the Toaster's color-scheme listener and the Now bar's pull
// handler; that trip went to /turn, in the (moment) layout.
// No soak runs in CI (#5291); this is its few-minute stand-in.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { NOW_SINGING, openNowFromBanner, queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const TURNS = 10;
// Measured over 10 turns: +7,560 Nodes before the fix (about 750 a turn), +115 after (template caches, GC slack).
const BUDGET = 400;

/** The phone's Nodes and listeners after a forced GC, as Performance.getMetrics reads them. */
async function retained(page: Page): Promise<{ nodes: number; listeners: number }> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('HeapProfiler.collectGarbage');
	await cdp.send('Performance.enable');
	const { metrics } = await cdp.send('Performance.getMetrics');
	await cdp.detach();
	const of = (name: string) => metrics.find((m) => m.name === name)?.value ?? NaN;
	return { nodes: of('Nodes'), listeners: of('JSEventListeners') };
}

/** Now on the phone's own turn: You're up, then its song (#5906). */
const mine = (phone: Page) => phone.locator(`[data-now-turn="up"], ${NOW_SINGING}`);
/** The banner opens Now on the turn; returns once Now leads with it. */
async function onNow(phone: Page): Promise<void> {
	await openNowFromBanner(phone, { timeout: 30_000 });
	await expect(mine(phone).first()).toBeVisible();
}
/** The turn sung and over: Now leads with it no longer. */
const after = (phone: Page) => expect(mine(phone)).toHaveCount(0, { timeout: 60_000 });

/** One round: Bo's song, then Ana's, with her Add made while Bo sings. Ends after Ana's song, on Now. */
async function round(bo: Page, ana: Page, k: number): Promise<void> {
	await queueReady(bo, 'bohemian');
	await onNow(bo);
	await queueReady(ana, k % 2 ? 'caroline' : 'livin');
	// Bo's 8 s song is all its own last 30 s, so Ana is told at once that she's up after it (#6237): her banner, once.
	await openNowFromBanner(ana, { timeout: 30_000 });
	await after(bo);
	await expect(mine(ana).first()).toBeVisible({ timeout: 30_000 });
	await after(ana);
}

test('own turns leave no retained Nodes behind', async ({ world }) => {
	test.setTimeout(600_000);
	await startFakeWorker(world);
	await world.openTv();
	const ana = await world.openPhone('Ana');
	const bo = await world.openPhone('Bo');
	for (const s of ['bohemian', 'caroline', 'livin']) await readySong(world, ana, s);
	// The first round loads Now's code, sonner's and their template caches, so the baseline is after it.
	await round(bo, ana, 0);
	const before = await retained(ana);
	for (let k = 1; k <= TURNS; k++) await round(bo, ana, k);
	const now = await retained(ana);
	test.info().annotations.push({ type: 'retained', description: JSON.stringify({ before, now }) });
	expect(now.nodes - before.nodes, `Nodes ${before.nodes} -> ${now.nodes}`).toBeLessThanOrEqual(BUDGET);
});
