// The page's clock, faked, for probes that move time on (a notice's expiry, an auto-hide, an invite running out).
import { expect, type Page } from '@playwright/test';

const stopped = new WeakSet<Page>();
const now = (page: Page) => page.evaluate(() => Date.now());

/** The page's clock, faked and stopped before it loads: it moves only by `jump`, however long the host takes between
 *  steps (a running clock let a slow host carry a page past a short window on its own). For a page with nothing of its
 *  own on timers (a gallery); a live app page keeps `page.clock.install()`'s running clock. */
export async function stopClock(page: Page): Promise<void> {
	await page.clock.install();
	await page.clock.pauseAt(Date.now() + 1_000);
	stopped.add(page);
}

/** Moves the page's faked clock on by exactly `ms`, firing what falls due. About 1 call in 6, Playwright returns from a
 *  clock call without the page's clock having moved (it drops the evaluate it sends the frame, and swallows why), so
 *  the jump lands as a pause at its time, read back off the page and sent again until it is there. A running clock
 *  (not `stopClock`'s) runs on from there. */
export async function jump(page: Page, ms: number): Promise<void> {
	const to = (await now(page)) + ms;
	for (let i = 0; i < 3 && (await now(page)) !== to; i++) await page.clock.pauseAt(to);
	const at = await now(page);
	if (at !== to) throw new Error(`the page's clock is at ${at}, not ${to}: the jump never landed`);
	if (stopped.has(page)) return;
	await page.clock.resume();
	// A resume can be dropped the same way: sent again until the clock runs past the jump.
	await expect
		.poll(async () => (await now(page)) > to || (await page.clock.resume(), false), { message: 'the clock runs on' })
		.toBe(true);
}
