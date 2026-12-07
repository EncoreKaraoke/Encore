// #3512 (screens/tv/PROBLEM-STATES §1's last row, §4; D-48, TV-66): a TV extra turning itself off for its frame rate
// has no TV copy, so on every problem state the screen draws the same before and after: the same screen, the same
// words, no band or notice, and the same pixels (a screenshot compared byte for byte, motion held still). The rows
// that change by themselves while read (a timed band or code) and the offline ones (no socket, so the guard is not
// armed: Can't reach the box, Reconnecting, and Too many screens, which closes its own) are left out. extras-auto-off.spec.ts has the frame the TV sends and the stage's own case.
import { writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { openProblem, PROBLEM_ROWS } from '../../world/tv-problems';
import { heardOff, recordSent, sentOf } from '../../world/tv-extra-off';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

/** The box's own switches: `beat-visualizer` on, the other built extras off (TV-66 turns off one at a time). Not
 *  `?extras=`: that pins the fixture TV's map, so the server's answer to an extra-off (the room's broadcast with the
 *  extra off in this screen's map, `tv.extras`) would never come. Set before the row loads. */
async function boxExtras(world: { openPhone(name: string): Promise<Page>; becomeHost(page: Page): Promise<void> }) {
	const admin = await world.openPhone('Admin');
	await world.becomeHost(admin);
	for (const [key, enabled] of [
		['beat-visualizer', true],
		['dense-cheers', false],
		['hype-meter', false],
		['phase-crossfade', false]
	] as const) {
		const res = await admin.request.put(`/api/admin/tv-extras/${key}`, { data: { enabled } });
		expect(res.status(), `PUT /api/admin/tv-extras/${key} ${enabled}`).toBe(200);
	}
}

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

const OWN = '[data-damage-exempt], footer.band .track, canvas, [data-viz]';

/** What the TV draws: its screen, its words, its bands and notices, and its pixels. The boxes a screen may repaint
 *  on its own (`data-damage-exempt`: the elapsed time, the beat; T-04's progress bar, which runs with the song) and
 *  an extra's own box are left out of both: its
 *  canvas, and T-04's visualizer band (`data-viz`), which is the extra's canvas while on and its still fallback once
 *  off, in the same box (StageViz). */
async function drawn(page: Page) {
	const words = await page.evaluate((own) => {
		const root = document.querySelector('[data-tv-root]')!.cloneNode(true) as HTMLElement;
		for (const el of root.querySelectorAll(own)) el.remove();
		return root.textContent?.replace(/\s+/g, ' ').trim() ?? '';
	}, OWN);
	const screen = await page.locator('[data-ui="enc-tv"]').getAttribute('data-screen');
	const notices = await page
		.locator('[role="status"], [role="alert"], [data-band]')
		.evaluateAll((els) =>
			els.map((e) => `${e.getAttribute('role')}|${e.getAttribute('data-band')}|${e.textContent?.trim()}`)
		);
	const pixels = await page.screenshot({
		// The page's own animations, as they are: `motion: 'reduce'` holds the screen still. Not `'disabled'`: that
		// finishes and restores the paused lyric wipe on every shot, which repaints Paused's sung line a level off (#3588).
		animations: 'allow',
		caret: 'hide',
		// Hidden rather than masked, so what is drawn over them (T-04's lyrics over its band) is still compared.
		style: `${OWN} { visibility: hidden !important; }`
	});
	return { screen, words, notices, pixels };
}

for (const row of PROBLEM_ROWS.filter((r) => !r.timed && !r.offline))
	test(`${row.screen} ${row.name}: an extra turning itself off changes nothing on screen`, async ({
		browser,
		world
	}, testInfo) => {
		await boxExtras(world);
		const room = await openProblem(browser, world.baseURL, row, { init: recordSent });
		try {
			// Past the guard's settle (SETTLE_MS): the page's own load is not an extra's frame cost.
			await room.page.waitForTimeout(2_500);
			expect(await sentOf(room.page)).toEqual([]);
			expect(await heardOff(room.page, 'beat-visualizer'), 'no answer before the extra-off').toBe(false);
			const before = await drawn(room.page);
			await jank(room.page, 60);
			await expect.poll(async () => (await sentOf(room.page)).length).toBe(1);
			expect((await sentOf(room.page))[0]).toMatchObject({ type: 'tv:extra-off', key: 'beat-visualizer' });
			// The server's answer: the room's next broadcast drops the extra from this screen's map. Anything the
			// extra-off would draw comes with it, so `after` is read once it has arrived.
			await expect.poll(() => heardOff(room.page, 'beat-visualizer')).toBe(true);
			const after = await drawn(room.page);
			expect(after.screen).toBe(before.screen);
			expect(after.words).toBe(before.words);
			expect(after.notices).toEqual(before.notices);
			// T-14's words follow the main TV's clock, so its picture moves by itself: its words and notices are the check.
			if (!row.moving && !after.pixels.equals(before.pixels)) {
				for (const [name, body] of [
					['before', before.pixels],
					['after', after.pixels]
				] as const) {
					writeFileSync(testInfo.outputPath(`${name}.png`), body);
					await testInfo.attach(name, { path: testInfo.outputPath(`${name}.png`), contentType: 'image/png' });
				}
				expect(false, 'the screenshot is byte-identical (before and after are attached)').toBe(true);
			}
		} finally {
			await room.close();
		}
	});
