// The new TV's handoff between singers (proposal 23): one turn after another, and a reload mid-song, T-03's You're up
// splash names each singer in turn before their band does, and the stage (T-04) carries one join QR on every frame,
// never two stacked and never none. Every rAF frame is read in the page, because a sampler from the test side lands a round
// trip late.
import { writeFileSync } from 'node:fs';
import { test, expect } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { putRoom } from '../../world/reactions';
import type { Page } from '@playwright/test';

interface Frame {
	at: number;
	screen: string;
	/** T-04's header chip name while it names who sings; '' otherwise. */
	bandName: string;
	/** The You're up splash's kicker and name ("You're up Maya"); '' off T-03. */
	intro: string;
	/** Painted joins (a QR plate, or the code) on the scene. */
	joins: number;
}

async function installRecorder(tv: Page): Promise<void> {
	await tv.addInitScript(() => {
		const w = window as unknown as { probeFrames: Frame[] };
		w.probeFrames = [];
		const shown = (el: Element) => {
			for (let e: Element | null = el; e; e = e.parentElement) {
				const s = getComputedStyle(e);
				if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false;
			}
			return true;
		};
		const words = (el: Element | null) => (el as HTMLElement | null)?.innerText.replace(/\s+/g, ' ').trim() ?? '';
		const SINGER =
			'[data-screen="T-04"] [data-tv-header]:is([data-word="singing"], [data-word="lastSong"]) [data-band-chip] .name';
		let last = '';
		const tick = () => {
			const scene = document.querySelector('main.scene');
			const f: Frame = {
				at: Date.now(),
				screen: scene?.getAttribute('data-screen') ?? '',
				// The header's chip while its word names who sings: Get ready's chip is the next singer (#6054).
				bandName: words(document.querySelector(SINGER)),
				intro: [...document.querySelectorAll('[data-screen="T-03"] [data-tv-splash] :is(.kick, .sign)')]
					.map((e) => e.textContent?.trim() ?? '')
					.join(' '),
				// TvQr's plate or code-only line (T-03), or T-04's header join (its anchor slot: QR mark, code, N here).
				joins: [...(scene?.querySelectorAll('.plate, .code-only, [data-tv-header] [data-slot="anchor"]') ?? [])].filter(
					shown
				).length
			};
			const key = JSON.stringify({ ...f, at: 0 });
			if (key !== last) w.probeFrames.push(f);
			last = key;
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
}

const frames = (tv: Page) => tv.evaluate(() => (window as unknown as { probeFrames: Frame[] }).probeFrames);
/** Online, with its sound really running (openTv()'s soundOn resumes the real context, after a reload too): the songs
 *  here play out on the TV. */
async function soundRuns(tv: Page) {
	const scene = tv.locator('main.scene');
	await expect(scene).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	await expect(scene).not.toHaveAttribute('data-screen', 'T-07', { timeout: 10_000 });
}
/** The singers the band named, in order, each run of one name once. */
const named = (fs: Frame[]) => fs.map((f) => f.bandName).filter((n, i, a) => n && n !== a[i - 1]);

for (const motion of ['no-preference', 'reduce'] as const) {
	test(`singer to singer, the stage names each in turn with one join QR on every frame (${motion})`, async ({
		world
	}) => {
		test.setTimeout(240_000);
		const worker = await startFakeWorker(world);
		try {
			const tv = await world.openTv();
			await tv.emulateMedia({ reducedMotion: motion });
			await installRecorder(tv);
			await tv.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
			await soundRuns(tv);
			const maya = await world.openPhone('Maya');
			const theo = await world.openPhone('Theo');
			const ana = await world.openPhone('Ana');
			// D-44 `next: off`: these songs are shorter than T-04's 20 s Get ready, which would name the next singer.
			await putRoom(maya, { tvOnScreen: { next: 'off' } });
			await readySong(world, maya, 'caroline');
			await readySong(world, theo, 'believin');
			await readySong(world, ana, 'bohemian');
			await queueReady(maya, 'caroline');
			await queueReady(theo, 'believin');
			await queueReady(ana, 'bohemian');

			// A TV reloaded during Maya's song: the recorder starts again with the page, so each page's frames are a
			// segment of their own.
			const segments: Frame[][] = [];
			await expect.poll(async () => named(await frames(tv)), { timeout: 60_000 }).toContain('Maya');
			segments.push(await frames(tv));
			await tv.reload();
			await soundRuns(tv);
			await expect.poll(async () => named(await frames(tv)), { timeout: 120_000 }).toContain('Ana');
			segments.push(await frames(tv));
			writeFileSync(test.info().outputPath('frames.json'), JSON.stringify(segments, null, 1));

			// Each singer in queue order, never one back after the next (the reload's page may join mid-Maya or later).
			const order = named(segments.flat()).filter((n, i, a) => n !== a[i - 1]);
			expect(order, 'the band named the singers out of turn').toEqual(['Maya', 'Theo', 'Ana']);
			// T-03 says "You're up" and the singer before each band names them, on the page that saw the turn start.
			for (const [name, seg] of [
				['Maya', segments[0]!],
				['Theo', segments[1]!],
				['Ana', segments[1]!]
			] as const) {
				const intro = seg.findIndex((f) => f.screen === 'T-03' && f.intro === `You're up ${name}`);
				const band = seg.findIndex((f) => f.bandName === name);
				expect(intro, `T-03 never said "You're up ${name}"`).toBeGreaterThanOrEqual(0);
				expect(intro, `${name}'s band came before T-03 named them`).toBeLessThan(band);
			}
			// ONE join on every stage frame, the swaps and the reload included: never two stacked, never none. The You're up
			// splash wears no header and no join for its 8 s (next-gen tv.md section 4, #6053), so T-03 has none.
			const badCount = segments
				.flat()
				.filter((f) => f.screen === 'T-04')
				.filter((f) => f.joins !== 1)
				.map((f) => [f.at, f.screen, f.joins]);
			expect(badCount, 'stage frames without exactly one join [at, screen, count]').toEqual([]);
		} finally {
			await worker.stop();
		}
	});
}
