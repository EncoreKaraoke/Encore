// The new TV's handoff between singers (proposal 23): one turn after another, and a reload mid-song, the stage names
// each singer in turn and carries one join QR on every frame, never two stacked and never none. Every rAF frame is
// read in the page, because a sampler from the test side lands a round trip late.
// shortcut: T-03 only shows while a singer's phone shows Start (D-37), and no phone sends that yet, so these turns
// go straight to T-04; specs/tv/T-03 covers the intro on fixtures. Assert T-03 here once the phone sends it.
import { writeFileSync } from 'node:fs';
import { test, expect } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

interface Frame {
	at: number;
	screen: string;
	/** T-04's top band chip name; '' off T-04. */
	bandName: string;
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
		let last = '';
		const tick = () => {
			const scene = document.querySelector('[data-ui="enc-tv"]');
			const f: Frame = {
				at: Date.now(),
				screen: scene?.getAttribute('data-screen') ?? '',
				bandName: words(document.querySelector('[data-screen="T-04"] .t04 header.band .chip .name')),
				// TvQr's plate or code-only line (T-03), or T-04's band join (the code, and the QR with `qr: always`).
				joins: [...(scene?.querySelectorAll('.plate, .code-only, .t04 .join') ?? [])].filter(shown).length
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
/** Online, with its sound really running: the songs here play out on the TV. The page reads its context a second
 *  after load, so T-07 "Tap for sound" comes then if the browser wants a press, and is pressed. */
async function pressed(tv: Page) {
	const scene = tv.locator('[data-ui="enc-tv"]');
	await expect(scene).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	const tap = tv.locator('[data-ui="enc-tv"][data-screen="T-07"] [data-tv-primary]');
	// Ten seconds, as a loaded box reads that second late.
	const asked = await tap.waitFor({ timeout: 10_000 }).catch(() => 'not asked');
	if (asked !== 'not asked') await tap.click();
	await expect(scene).not.toHaveAttribute('data-screen', 'T-07');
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
			await pressed(tv);
			const maya = await world.openPhone('Maya');
			const theo = await world.openPhone('Theo');
			const ana = await world.openPhone('Ana');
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
			await pressed(tv);
			await expect.poll(async () => named(await frames(tv)), { timeout: 120_000 }).toContain('Ana');
			segments.push(await frames(tv));
			writeFileSync(test.info().outputPath('frames.json'), JSON.stringify(segments, null, 1));

			// Each singer in queue order, never one back after the next (the reload's page may join mid-Maya or later).
			const order = named(segments.flat()).filter((n, i, a) => n !== a[i - 1]);
			expect(order, 'the band named the singers out of turn').toEqual(['Maya', 'Theo', 'Ana']);
			// ONE join on every stage frame, the swaps and the reload included: never two stacked, never none.
			const badCount = segments
				.flat()
				.filter((f) => f.screen === 'T-03' || f.screen === 'T-04')
				.filter((f) => f.joins !== 1)
				.map((f) => [f.at, f.screen, f.joins]);
			expect(badCount, 'stage frames without exactly one join [at, screen, count]').toEqual([]);
		} finally {
			await worker.stop();
		}
	});
}
