// "Everyone's up" (proposal 41, PR 2), on the TV. Theo makes his waiting song everyone's; Maya's song ends. The TV's
// card reads "Everyone's up", the song, then "from Theo", and moves nothing. Then every lyric row takes the room's
// gold, one "Everyone" cue stands over the first line, and the active word keeps Theo's colour. The Up next board
// says "Everyone" for that turn. `P41_OUT=<dir>` writes the frames (TV 1920 and 1280), the TV's recording and
// `gif-start.txt`, the second in it where the skip lands, so the GIF can start there.
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openQueue, queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand } from './audio-probe-support';

const OUT = process.env.P41_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

const SECS = 60;
test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }] });

let recordedAt = 0;
async function screen(browser: Browser, world: World, width: number, height: number, real: boolean): Promise<Page> {
	// With P41_OUT the real TV is recorded too, for the card-and-first-line GIF.
	const recordVideo = OUT && real ? { dir: OUT, size: { width: 960, height: 540 } } : undefined;
	const ctx = await browser.newContext({ viewport: { width, height }, baseURL: world.baseURL, recordVideo });
	if (recordVideo) recordedAt = Date.now();
	if (real) await ctx.addCookies([world.tvCookie]);
	const page = await ctx.newPage();
	await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
	await page.locator(SEL.tvConnected).waitFor({ state: 'attached', timeout: 15_000 });
	await page.evaluate(() => {
		const w = window as unknown as { cls: number; shifts: string[] };
		w.cls = 0;
		w.shifts = [];
		new PerformanceObserver((l) => {
			// The card and the reel only: the lower third's own moves at a song change are not this card's.
			for (const e of l.getEntries() as unknown as { value: number; sources: { node?: Node }[] }[]) {
				const ours = e.sources.filter((s) => (s.node as Element)?.closest?.('.takeover-layer, .lyrics'));
				if (!ours.length) continue;
				w.cls += e.value;
				w.shifts.push(`${e.value.toFixed(4)} ${ours.map((s) => (s.node as Element).className).join(' ')}`);
			}
		}).observe({ type: 'layout-shift' });
	});
	await page.mouse.click(Math.round(width / 2), Math.round(height / 2));
	return page;
}
const shoot = async (page: Page, name: string) => {
	if (OUT) await page.screenshot({ path: `${OUT}/${name}.png` });
};
const cls = (page: Page) => page.evaluate(() => (window as unknown as { cls: number }).cls);

test('the TV says Everyone’s up, from Theo, lights every row and keeps Theo’s colour on the word', async ({
	browser,
	world
}) => {
	test.setTimeout(4 * 60_000);
	const worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const tv = await screen(browser, world, 1920, 1080, true);
		const copy = await screen(browser, world, 1280, 720, false);
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		await world.becomeHost(maya);
		await maya.request.put('/api/room/settings', {
			data: { patch: { lyricsHighlight: 'word', lyricsBall: 'bounce' } }
		});
		await readySong(world, maya, 'caroline');
		await readySong(world, theo, 'believin');
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');
		await openQueue(theo);
		const toggle = theo.locator(SEL.queueRow, { hasText: 'believin' }).locator('[data-testid="row-for-room"]');
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');

		for (const p of [maya, theo]) await p.goto('/');

		// Maya's song ends: Theo's turn comes up as the room's, on the TV.
		if (OUT) writeFileSync(`${OUT}/gif-start.txt`, String(Math.max(0, (Date.now() - recordedAt) / 1000 - 0.3)));
		await sendPlayerCommand(maya, { cmd: 'skip' });
		const tvCard = async (page: Page, name: string) => {
			const card = page.locator(`${SEL.takeoverShown} ${SEL.stateNext}`);
			await expect(card).toBeVisible({ timeout: 20_000 });
			await expect(card.locator(SEL.upLabel)).toHaveText("Everyone's up");
			await expect(card.locator('.up-name')).toContainText(/believin/i);
			await expect(card.locator('.up-song')).toHaveText('from Theo');
			await card.evaluate((el) => Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished)));
			await shoot(page, name);
		};
		// The TV says it to the room; the old phones' flood is gone (ENC-TURN-090).
		await Promise.all([tvCard(tv, 'tv-1920-card'), tvCard(copy, 'tv-1280-card')]);

		// The song: every row the room's, one cue over the first line, and the word in Theo's colour, not the gold.
		await expect(tv.locator(SEL.lyricsRowCurrent)).toBeVisible({ timeout: 30_000 });
		const rows = await tv.evaluate(() => {
			const all = [...document.querySelectorAll('.lyrics .row')];
			return {
				rows: all.length,
				chorus: all.filter((r) => r.classList.contains('chorus')).length,
				cues: [...document.querySelectorAll('.lyrics .chorus-cue')].map((c) => c.textContent?.trim()),
				cueRow: all.findIndex((r) => r.querySelector('.chorus-cue'))
			};
		});
		expect(rows.rows).toBeGreaterThan(3);
		expect(rows.chorus, 'every row is the room’s').toBe(rows.rows);
		expect(rows.cues, 'one cue, at the first line').toEqual(['Everyone']);
		expect(rows.cueRow).toBe(0);
		const word = tv.locator('.lyrics .row.current .word.active');
		await expect(word).toHaveCount(1, { timeout: 15_000 });
		// The sung part is the copy revealed over the word (`::after`).
		const ink = await word.evaluate((el) => getComputedStyle(el, '::after').color);
		expect(ink, 'the active word keeps the singer, not the room gold').not.toBe('rgb(255, 223, 122)');
		await shoot(tv, 'tv-1920-song');
		await shoot(copy, 'tv-1280-song');

		for (const page of [tv, copy])
			expect(
				await cls(page),
				`the card and the song move nothing: ${await page.evaluate(() => (window as unknown as { shifts: string[] }).shifts.join(' | '))}`
			).toBe(0);
		// Closing the context writes the recording.
		if (OUT) {
			await tv.waitForTimeout(4_000);
			await tv.context().close();
		}
	} finally {
		await worker.stop();
	}
});
