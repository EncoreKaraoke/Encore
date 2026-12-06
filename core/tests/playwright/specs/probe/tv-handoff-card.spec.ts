// THE "NOW SINGING" MOMENT NAMES ONLY THE NEW SINGER, on the new TV, where it is the intro (T-03), and only at a
// change of singer (integration sweep 1: IN-03, IN-P1, #989).
//
// IN-03: at a natural end whose preload had not finished, the old TV's loading card named the singer who had just
// finished. Here the miss is FORCED: the TV's media requests are held from the moment the next song is queued until
// the last one has ended, on half the handoffs.
//
// IN-P1: reloading the TV mid-song put the card back over the song.
//
// #989: a TV opened onto a song already up showed its lyrics, then the card, then the lyrics again.
//
// All three read every render of T-03's sign, and whether T-04's lyrics are up, through a MutationObserver, because a
// flash lasts one server round trip and a sampler 150 ms apart misses it.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import { processTrack, readMaster, sendPlayerCommand, serverPlayback, tapStage, TRACKS } from './audio-probe-support';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const LYRIC_ROW = SEL.tvLyricRow;
const SIGN = `${SEL.tvIntro} ${SEL.tvIntroSign}`;

interface SignRender {
	at: number;
	/** T-03's sign ('' when T-03 is not up). */
	text: string;
	/** A lyric line is on the stage. */
	lyrics: boolean;
}

/** Every text T-03's sign shows, and whether lyrics are up, stamped with `Date.now()`. Installed before the page's
 *  first script, and again on every reload. */
async function installRecorder(tv: Page): Promise<void> {
	await tv.addInitScript(
		({ row, sign }) => {
			const w = window as unknown as { probeSigns: SignRender[] };
			w.probeSigns = [];
			let last = '';
			const read = () => {
				const el = document.querySelector<HTMLElement>(sign);
				const text = el ? el.innerText.replace(/\s+/g, ' ').trim() : '';
				const lyrics = !!document.querySelector(row);
				if (`${text}|${lyrics}` === last) return;
				last = `${text}|${lyrics}`;
				w.probeSigns.push({ at: Date.now(), text, lyrics });
			};
			new MutationObserver(read).observe(document, { subtree: true, childList: true, characterData: true });
		},
		{ row: LYRIC_ROW, sign: SIGN }
	);
}

async function recordSigns(tv: Page): Promise<void> {
	await installRecorder(tv);
	await tv.reload();
}

const signsSince = (tv: Page, since: number) =>
	tv.evaluate((t) => (window as unknown as { probeSigns: SignRender[] }).probeSigns.filter((c) => c.at >= t), since);

async function queueReady(phone: Page, q: string): Promise<void> {
	await openBrowseFromHome(phone);
	await phone.locator(SEL.search).fill(q);
	await phone.locator(SEL.addTurn).first().click();
}

test('at 20 natural ends, half with a missed preload, the intro only ever names the singer who is starting', async ({
	world
}) => {
	test.setTimeout(600_000);
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const song = { Maya: TRACKS.caroline, Theo: TRACKS.believin };
		for (const t of Object.values(song)) await processTrack(maya, world.baseURL, t);

		const tv = await world.openTv();
		// Held media requests wait here until the handoff is under way.
		let hold = false;
		const held: (() => void)[] = [];
		await tv.route(
			(u) => u.pathname.startsWith('/media/'),
			(route) => {
				if (hold) held.push(() => void route.continue().catch(() => {}));
				else void route.continue().catch(() => {});
			}
		);
		await recordSigns(tv);
		await tapStage(tv);
		const intro = tv.locator(SEL.tvIntro);

		await queueReady(maya, song.Maya.q);
		await expect(intro).toContainText('Maya', { timeout: 30_000 });
		await expect(intro).toBeHidden({ timeout: 15_000 });

		const flashes: string[] = [];
		let singing: 'Maya' | 'Theo' = 'Maya';
		for (let i = 0; i < 20; i++) {
			const next: 'Maya' | 'Theo' = singing === 'Maya' ? 'Theo' : 'Maya';
			// Two missed, two gapless, so each singer hands over both ways.
			const missed = Math.floor(i / 2) % 2 === 0;
			hold = missed;
			await queueReady(next === 'Maya' ? maya : theo, song[next].q);
			await expect(tv.locator(SEL.tvNextUp)).toContainText(next, { timeout: 10_000 });
			const before = (await serverPlayback(world.baseURL)).state.currentEntryId;
			const t0 = Date.now();
			// Near the end of an 8 s track, so the song ends by itself.
			await sendPlayerCommand(singing === 'Maya' ? maya : theo, { cmd: 'seek', positionSec: 7.2 });
			await expect
				.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId, { timeout: 15_000 })
				.not.toBe(before);
			await expect(intro).toContainText(next, { timeout: 10_000 });
			if (missed) await tv.waitForTimeout(300);
			hold = false;
			for (const go of held.splice(0)) go();
			await expect(intro).toBeHidden({ timeout: 15_000 });
			const shown = (await signsSince(tv, t0)).map((c) => c.text).filter(Boolean);
			expect(shown.length, `handoff ${i + 1}: no intro was recorded at all`).toBeGreaterThan(0);
			for (const text of shown) {
				if (text.includes(singing) || !text.includes(next)) {
					flashes.push(`handoff ${i + 1} (${missed ? 'missed preload' : 'gapless'}) ${singing}→${next}: "${text}"`);
				}
			}
			singing = next;
		}
		expect(flashes, 'the intro named someone other than the singer starting').toEqual([]);
	} finally {
		await worker.stop();
	}
});

test('reloading the TV mid-song does not put the intro back over the song', async ({ world }) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		await processTrack(maya, world.baseURL, TRACKS.caroline);
		const tv = await world.openTv();
		await recordSigns(tv);
		await tapStage(tv);
		const intro = tv.locator(SEL.tvIntro);

		await queueReady(maya, TRACKS.caroline.q);
		// The evening's first song still opens on its intro: the recorder sees it, so its silence below means something.
		await expect(intro).toContainText('Maya', { timeout: 30_000 });
		await expect(intro).toBeHidden({ timeout: 15_000 });
		// About 2 s into an 8 s track: still playing well past an intro's count after the reload.
		await tv.waitForTimeout(2_000);
		const reloadAt = Date.now();
		await tv.reload();
		await tapStage(tv);
		await expect.poll(async () => (await readMaster(tv))?.paused, { timeout: 30_000 }).toBe(false);
		expect((await readMaster(tv))!.currentTime, 'the song restarted instead of resuming').toBeGreaterThan(1.5);
		await tv.waitForTimeout(500);
		const shown = (await signsSince(tv, reloadAt)).map((c) => c.text).filter(Boolean);
		expect(shown, 'the intro showed after the reload').toEqual([]);
	} finally {
		await worker.stop();
	}
});

test('a TV opened onto a song that is already up never puts the intro over its lyrics', async ({ world, browser }) => {
	// A real bug since #3159, not the port: the stage is keyed on being the room's TV, so a TV opened mid-song mounts
	// T-04 once more as that settles, and its lyrics go for ~50 ms and come back.
	test.fixme(true, 'the stage remounts as a TV opened mid-song becomes the room’s TV (#3159 `{#key main}`)');
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		await processTrack(maya, world.baseURL, TRACKS.caroline);
		await queueReady(maya, TRACKS.caroline.q);
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).not.toBeNull();

		// No TV until now. The recorder must be in before the page's first script.
		const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
		const tv = await ctx.newPage();
		await installRecorder(tv);
		await tv.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
		await tapStage(tv);
		await expect(tv.locator(LYRIC_ROW).first()).toBeVisible({ timeout: 30_000 });
		await tv.waitForTimeout(3_000);

		const renders = await signsSince(tv, 0);
		const timeline = JSON.stringify(renders);
		// Once the lyrics are up they stay up, and no intro comes back over a song already showing.
		const firstLyrics = renders.findIndex((r) => r.lyrics);
		expect(firstLyrics, `the lyrics never showed: ${timeline}`).toBeGreaterThanOrEqual(0);
		expect(
			renders.slice(firstLyrics).every((r) => r.lyrics && !r.text),
			`the lyrics went away again: ${timeline}`
		).toBe(true);
		await ctx.close();
	} finally {
		await worker.stop();
	}
});
