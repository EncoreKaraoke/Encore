// THE HANDOFF ON THE NEW TV (proposal 15), at a skip and at a natural end. Each turn goes from one T-04 through the
// next singer's T-03 You're up splash to their T-04: the stage is never empty or the lobby between queued songs. T-03's own
// lines come in at full and hold still, with no fade and no line rising (the scene itself flickers on, #3857), while its count steps down through the room's intro,
// then cuts to the new singer's band at full with one band on screen, and the new song's current line is up within two
// seconds. Every animation frame is logged in the page, so the probe reads the swap itself rather than a screenshot of
// it, in both motion modes.
import { writeFileSync } from 'node:fs';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand } from './audio-probe-support';
import { putRoom } from '../../world/reactions';
import type { Page } from '@playwright/test';

interface Frame {
	t: number;
	screen: string;
	/** The scene's own opacity: its power-down and flicker-on at a screen change (#3857), 1 under reduced motion. */
	scene: number;
	/** `header.band`s on the scene: one while a song is up. */
	bands: number;
	/** The band's singer, '' with none. */
	band: string;
	/** T-04's part composited up the tree; 0 with none. */
	stageOpacity: number;
	/** The current lyric line's text, '' with none. */
	cur: string;
	/** T-03's sign (the singer), '' off T-03. */
	intro: string;
	/** T-03's count pill, '' off T-03. */
	count: string;
	/** The least composited opacity of T-03's column lines (the dots, kicker, sign, song, count, Then); 0 off T-03. */
	introOpacity: number;
	/** Whether any of those lines is moved by a transform (a line rising into place); false off T-03. */
	introMoved: boolean;
}

async function logFrames(tv: Page): Promise<void> {
	await tv.addInitScript(() => {
		const w = window as unknown as { handoffFrames: Frame[] };
		w.handoffFrames = [];
		// The screen's own opacity, under the scene: the scene's power-down and flicker-on (#3857) are `scene`.
		const composited = (el: Element | null) => {
			let o = el ? 1 : 0;
			for (let e = el; e && !e.matches('main.scene'); e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
			return Math.round(o * 100) / 100;
		};
		const words = (el: Element | null) => (el as HTMLElement | null)?.innerText.replace(/\s+/g, ' ').trim() ?? '';
		let last = '';
		const tick = () => {
			const scene = document.querySelector('main.scene');
			const stage = document.querySelector('[data-screen="T-04"] .t04');
			// The You're up splash's type (#6053): it lands at full over the flood; only the digit crossfades, inside `.starts`.
			const lines = [
				...document.querySelectorAll('[data-screen="T-03"] [data-tv-splash] .poster > :is(.kick, .who, .sa, .starts)')
			];
			const f: Frame = {
				t: performance.now(),
				screen: scene?.getAttribute('data-screen') ?? '',
				scene: scene ? Math.round(Number(getComputedStyle(scene).opacity) * 100) / 100 : 0,
				bands: scene?.querySelectorAll('header.band').length ?? 0,
				// The header's chip while its word names who sings: Get ready's chip is the next singer (#6054).
				band: words(
					stage?.querySelector(
						'[data-tv-header]:is([data-word="singing"], [data-word="lastSong"]) [data-band-chip] .name'
					) ?? null
				),
				stageOpacity: composited(stage),
				cur: words(stage?.querySelector('.ly[data-role="cur"]') ?? null),
				intro: document.querySelector('[data-screen="T-03"] [data-tv-splash] .sign')?.textContent?.trim() ?? '',
				count: document.querySelector('[data-screen="T-03"] [data-starts]')?.textContent?.trim() ?? '',
				introOpacity: lines.length ? Math.min(...lines.map(composited)) : 0,
				introMoved: lines.some((e) => getComputedStyle(e).transform !== 'none')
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
			// D-44 `next: off`: these songs are shorter than T-04's 20 s Get ready, which would name the next singer.
			await putRoom(maya, { tvOnScreen: { next: 'off' } });
			for (const q of ['caroline', 'believin', 'prayer']) await readySong(world, maya, q);
			const tv = await world.openTv();
			if (reduced) await tv.emulateMedia({ reducedMotion: 'reduce' });
			await logFrames(tv);
			await tv.reload();
			// Theo's song plays out on the TV, so its sound must really run: openTv()'s soundOn resumes the real
			// context, the reload included.
			const scene = tv.locator('main.scene');
			await expect(scene).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
			await expect(scene).not.toHaveAttribute('data-screen', 'T-07', { timeout: 10_000 });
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
				// T-03 names them first, and cuts in at full: no fade.
				const intro = span.filter((f) => f.screen === 'T-03' && f.intro === name && f.t < at.t);
				expect(intro.length, `T-03 never named ${name} before their band`).toBeGreaterThan(0);
				expect(intro[0]!.introOpacity, `${name}'s T-03 fades in rather than cutting`).toBe(1);
				// The scene flickers on with motion (#3857, SHARED §9), and cuts under reduced motion.
				const flicker = intro.some((f) => f.scene < 1);
				expect(flicker, `${name}'s T-03 scene ${reduced ? 'flickers under reduced motion' : 'never flickers on'}`).toBe(
					!reduced
				);
				// It holds still: no line rising into place, no fade on the way out.
				const moving = intro.filter((f) => f.introOpacity !== 1 || f.introMoved).map((f) => [f.t, f.introOpacity]);
				expect(moving, `${name}'s T-03 frames that fade or move [t, opacity]`).toEqual([]);
				// It holds for the room's intro (5 s by default), its count stepping down, then cuts to the band.
				const held = at.t - intro[0]!.t;
				expect(held, `${name}'s T-03 held ${Math.round(held)} ms`).toBeGreaterThan(3_000);
				expect(held, `${name}'s T-03 held ${Math.round(held)} ms`).toBeLessThan(9_000);
				const counts = intro.map((f) => Number(/\d+/.exec(f.count)?.[0] ?? 0)).filter((n, i, a) => n !== a[i - 1]);
				expect(counts.length, `${name}'s count stepped: ${counts.join(', ')}`).toBeGreaterThan(1);
				expect(counts, `${name}'s count went back up`).toEqual([...counts].sort((a, b) => b - a));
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
