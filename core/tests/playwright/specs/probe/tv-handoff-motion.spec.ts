// THE HANDOFF ON THE NEW TV (proposal 15), at a skip and at a natural end. Each turn goes straight from one T-04 to the
// next: the stage is never empty or the lobby between queued songs, the new singer's band cuts in at full with one
// band on screen, and the new song's current line is up within two seconds. Every animation frame is logged in the page,
// so the probe reads the swap itself rather than a screenshot of it, in both motion modes.
// shortcut: T-03 "Now singing" only shows while a singer's phone shows Start (D-37), which no phone sends yet, so the
// old card's fade in and out, its hold, and its rise of lines are not asserted here; add T-03's motion back once the
// phone sends Start.
import { writeFileSync } from 'node:fs';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand } from './audio-probe-support';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

interface Frame {
	t: number;
	screen: string;
	/** `header.band`s on the scene: one while a song is up. */
	bands: number;
	/** The band's singer, '' with none. */
	band: string;
	/** T-04's part composited up the tree; 0 with none. */
	stageOpacity: number;
	/** The current lyric line's text, '' with none. */
	cur: string;
}

async function logFrames(tv: Page): Promise<void> {
	await tv.addInitScript(() => {
		const w = window as unknown as { handoffFrames: Frame[] };
		w.handoffFrames = [];
		const composited = (el: Element | null) => {
			let o = el ? 1 : 0;
			for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
			return Math.round(o * 100) / 100;
		};
		const words = (el: Element | null) => (el as HTMLElement | null)?.innerText.replace(/\s+/g, ' ').trim() ?? '';
		let last = '';
		const tick = () => {
			const scene = document.querySelector('[data-ui="enc-tv"]');
			const stage = document.querySelector('[data-screen="T-04"] .t04');
			const f: Frame = {
				t: performance.now(),
				screen: scene?.getAttribute('data-screen') ?? '',
				bands: scene?.querySelectorAll('header.band').length ?? 0,
				band: words(stage?.querySelector('header.band .chip .name') ?? null),
				stageOpacity: composited(stage),
				cur: words(stage?.querySelector('.ly[data-role="cur"]') ?? null)
			};
			const key = JSON.stringify({ ...f, t: 0 });
			if (key !== last) w.handoffFrames.push(f);
			last = key;
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
}

const frames = (tv: Page) => tv.evaluate(() => (window as unknown as { handoffFrames: Frame[] }).handoffFrames);
const bandNow = async (tv: Page) => (await frames(tv)).at(-1)?.band ?? '';

for (const reduced of [false, true]) {
	test(`at a skip and at a natural end the stage cuts to the next singer, never empty (${reduced ? 'reduce' : 'motion'})`, async ({
		world
	}) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world, { longLyricLines: true });
		try {
			const maya = await world.openPhone('Maya');
			const theo = await world.openPhone('Theo');
			const ana = await world.openPhone('Ana');
			for (const q of ['caroline', 'believin', 'prayer']) await readySong(world, maya, q);
			const tv = await world.openTv();
			if (reduced) await tv.emulateMedia({ reducedMotion: 'reduce' });
			await logFrames(tv);
			await tv.reload();
			// Theo's song plays out on the TV, so its sound must really run: the page reads its context a second after
			// load, and T-07 "Tap for sound" comes then if the browser wants a press.
			const scene = tv.locator('[data-ui="enc-tv"]');
			await expect(scene).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
			const tap = tv.locator('[data-ui="enc-tv"][data-screen="T-07"] [data-tv-primary]');
			// Ten seconds, as a loaded box reads that second late.
			const asked = await tap.waitFor({ timeout: 10_000 }).catch(() => 'not asked');
			if (asked !== 'not asked') await tap.click();
			await expect(scene).not.toHaveAttribute('data-screen', 'T-07');
			await queueReady(maya, 'caroline');
			await expect.poll(() => bandNow(tv), { timeout: 30_000 }).toBe('Maya');
			await queueReady(theo, 'believin');
			await queueReady(ana, 'prayer');
			// A skip onto Theo, then Theo's song plays out onto Ana.
			await sendPlayerCommand(maya, { cmd: 'skip' });
			await expect.poll(() => bandNow(tv), { timeout: 30_000 }).toBe('Theo');
			await expect.poll(() => bandNow(tv), { timeout: 60_000 }).toBe('Ana');
			await tv.waitForTimeout(2_500);
			const log = await frames(tv);
			writeFileSync(test.info().outputPath('frames.json'), JSON.stringify(log, null, 1));

			const from = log.findIndex((f) => f.band === 'Maya');
			const span = log.slice(from);
			// Never empty, never the lobby, between the queued turns.
			const away = span.filter((f) => !['T-03', 'T-04', 'T-05'].includes(f.screen)).map((f) => [f.t, f.screen]);
			expect(away, 'frames off the stage between queued songs [t, screen]').toEqual([]);
			const doubled = span.filter((f) => f.bands > 1).map((f) => f.t);
			expect(doubled, 'frames with two bands on the scene').toEqual([]);
			const order = span.map((f) => f.band).filter((n, i, a) => n && n !== a[i - 1]);
			expect(order, 'the band named the singers out of turn').toEqual(['Maya', 'Theo', 'Ana']);

			for (const name of ['Theo', 'Ana']) {
				const at = span.find((f) => f.band === name)!;
				// A cut: the new band's first frame is at full, in both motion modes.
				expect(at.stageOpacity, `${name}'s stage fades in rather than cutting`).toBe(1);
				// The song's words come in: its current line within two seconds (a loaded host paints far apart).
				const sung = span.some((f) => f.band === name && f.cur && f.t <= at.t + 2_000);
				expect(sung, `${name}'s current line was not up within 2 s`).toBe(true);
			}
		} finally {
			await worker.stop();
		}
	});
}
