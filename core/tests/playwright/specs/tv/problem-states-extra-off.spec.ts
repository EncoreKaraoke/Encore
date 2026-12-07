// #3512 (screens/tv/PROBLEM-STATES §1's last row, §4; D-48, TV-66): a TV extra turning itself off for its frame rate
// has no TV copy, so on every problem state the screen draws the same before and after: the same screen, the same
// words, no band or notice, and the same pixels (a screenshot compared byte for byte, motion held still). The rows
// that change by themselves while read (a timed band or code) and the offline ones (no socket, so the guard is not
// armed: Can't reach the box, Reconnecting, and Too many screens, which closes its own) are left out. extras-auto-off.spec.ts has the frame the TV sends and the stage's own case.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { openProblem, PROBLEM_ROWS } from '../../world/tv-problems';
import { recordSent, sentOf } from '../../world/tv-extra-off';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

/** One frame of `ms` on the page's main thread, the way a decode or a GC would block it. */
const jank = (page: Page, ms: number) =>
	page.evaluate(
		(ms) =>
			new Promise<void>((done) =>
				requestAnimationFrame(() => {
					const t = performance.now();
					while (performance.now() - t < ms);
					done();
				})
			),
		ms
	);

/** What the TV draws: its screen, its words, its bands and notices, and its pixels. The boxes a screen may repaint
 *  on its own (`data-damage-exempt`: the elapsed time, the beat) and an extra's canvas are left out of both. */
async function drawn(page: Page) {
	const words = await page.evaluate(() => {
		const root = document.querySelector('[data-tv-root]')!.cloneNode(true) as HTMLElement;
		for (const el of root.querySelectorAll('[data-damage-exempt], canvas')) el.remove();
		return root.textContent?.replace(/\s+/g, ' ').trim() ?? '';
	});
	const screen = await page.locator('[data-ui="enc-tv"]').getAttribute('data-screen');
	const notices = await page
		.locator('[role="status"], [role="alert"], [data-band]')
		.evaluateAll((els) =>
			els.map((e) => `${e.getAttribute('role')}|${e.getAttribute('data-band')}|${e.textContent?.trim()}`)
		);
	const pixels = await page.screenshot({
		animations: 'disabled',
		caret: 'hide',
		mask: [page.locator('[data-damage-exempt], canvas')]
	});
	return { screen, words, notices, pixels };
}

for (const row of PROBLEM_ROWS.filter((r) => !r.timed && !r.offline))
	test(`${row.screen} ${row.name}: an extra turning itself off changes nothing on screen`, async ({
		browser,
		world
	}) => {
		const room = await openProblem(browser, world.baseURL, row, {
			overrides: { extras: 'beat-visualizer' },
			init: recordSent
		});
		try {
			// Past the guard's settle (SETTLE_MS): the page's own load is not an extra's frame cost.
			await room.page.waitForTimeout(2_500);
			expect(await sentOf(room.page)).toEqual([]);
			const before = await drawn(room.page);
			await jank(room.page, 60);
			await expect.poll(async () => (await sentOf(room.page)).length).toBe(1);
			expect((await sentOf(room.page))[0]).toMatchObject({ type: 'tv:extra-off', key: 'beat-visualizer' });
			const after = await drawn(room.page);
			expect(after.screen).toBe(before.screen);
			expect(after.words).toBe(before.words);
			expect(after.notices).toEqual(before.notices);
			// T-14's words follow the main TV's clock, so its picture moves by itself: its words and notices are the check.
			if (!row.moving) expect(after.pixels.equals(before.pixels), 'the screenshot is byte-identical').toBe(true);
		} finally {
			await room.close();
		}
	});
