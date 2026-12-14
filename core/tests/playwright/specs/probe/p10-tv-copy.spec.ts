// P10, the screen half. The old TV's seat model (a muted copy with its chip, "Make this the TV", the seat verdict, two
// player slots) is gone with the old TV; the new TV's second screen is a quiet copy, held by tv-copy-quiet.spec.ts.
// What stays here runs on the new TV alone.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import { trackMedia } from '../../world/media';
import {
	TRACKS,
	readStage,
	processTrack,
	queueReadyTrack,
	sendPlayerCommand,
	serverPlayback,
	tapStage
} from './audio-probe-support';
import type { Browser, Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

type Screen = { page: Page; sent: { ended: string[] } };

/** `HTMLMediaElement.HAVE_CURRENT_DATA`: the element has data at its current time. */
const HAVE_CURRENT_DATA = 2;

/**
 * The room's TV (the world's screen) on its own context, keeping every `ended` it sends and every media `error` on
 * the page. `resumeMs` slows AudioContext.resume(), as a real TV's audio start can be (pitch-shift.ts allows 10 s).
 */
async function openTv(browser: Browser, world: World, resumeMs: number): Promise<Screen> {
	const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
	await ctx.addCookies([world.tvCookie]);
	const page = await ctx.newPage();
	// The new TV's one song element is never in the DOM: record it as it plays, so `readStage` sees it.
	await trackMedia(page);
	await page.addInitScript((resumeMs: number) => {
		const w = window as unknown as { __mediaErrors: string[] };
		w.__mediaErrors = [];
		addEventListener(
			'error',
			(e) => {
				if (e.target instanceof HTMLMediaElement) w.__mediaErrors.push(e.target.getAttribute('src') ?? '');
			},
			true
		);
		if (resumeMs > 0) {
			const R = AudioContext.prototype.resume;
			AudioContext.prototype.resume = function () {
				return new Promise<void>((ok) => setTimeout(() => R.call(this).then(ok, ok), resumeMs));
			};
		}
	}, resumeMs);
	const sent = { ended: [] as string[] };
	page.on('websocket', (ws) =>
		ws.on('framesent', (f) => {
			if (!String(f.payload).includes('"tv:telemetry"')) return;
			const frame = JSON.parse(String(f.payload)) as { status: string; entryId?: string };
			if (frame.status === 'ended') sent.ended.push(frame.entryId ?? '');
		})
	);
	await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
	return { page, sent };
}

const mediaErrorsOf = (tv: Page) => tv.evaluate(() => (window as unknown as { __mediaErrors: string[] }).__mediaErrors);

// THE SKIP ONTO A GUIDE-MIX SONG. A plain song plays; a skip makes a guide-mix song current, whose graph decision is
// pending for as long as the audio start takes. Until Bo's song is heard, the skipped song must not be.
for (const resumeMs of [0, 3_000, 8_000]) {
	test(`a skip onto a guide-mix song never plays the skipped song under the next card (audio start +${resumeMs} ms)`, async ({
		browser,
		world
	}) => {
		test.setTimeout(240_000);
		const ana = await world.openPhone('Ana');
		const bo = await world.openPhone('Bo');
		const plain = await startFakeWorker(world, { guideMix: false, seconds: 60 });
		const anaMedia = (await processTrack(ana, world.baseURL, TRACKS.caroline)).id;
		await plain.stop();
		const mix = await startFakeWorker(world, { guideMix: true, seconds: 60 });
		try {
			const boMedia = (await processTrack(bo, world.baseURL, TRACKS.believin)).id;
			const tv = await openTv(browser, world, resumeMs);
			await tapStage(tv.page);
			await openBrowseFromHome(ana);
			await queueReadyTrack(ana, TRACKS.caroline);
			await openBrowseFromHome(bo);
			await queueReadyTrack(bo, TRACKS.believin);
			// Heard: playing, with data. An element switching songs keeps the old `currentSrc` until it loads the new one,
			// unpaused at readyState 0 and time 0 (the nightly's one "Ana" sample), when nothing can be heard.
			const playingSrc = async () =>
				(await readStage(tv.page)).elems
					.filter((m) => !m.paused && !m.muted && m.readyState >= HAVE_CURRENT_DATA)
					.map((m) => m.src);
			await expect.poll(async () => (await playingSrc()).join(), { timeout: 60_000 }).toContain(anaMedia);
			await tv.page.waitForTimeout(4_000);
			const anaEntry = (await serverPlayback(world.baseURL)).state.currentEntryId;
			await sendPlayerCommand(ana, { cmd: 'skip' });
			// From the moment the room is on Bo's song until Bo's song is heard: never Ana's.
			await expect
				.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId, { timeout: 10_000 })
				.not.toBe(anaEntry);
			expect((await serverPlayback(world.baseURL)).state.currentEntryId, "the server dropped Bo's song").toBeTruthy();
			const heard: string[][] = [];
			// Watched until Bo is HEARD (up to 20 s), however long the audio start takes, not for a fixed window.
			const until = Date.now() + 20_000;
			while (Date.now() < until) {
				const now = await playingSrc();
				heard.push(now);
				if (now.some((src) => src.includes(boMedia))) break;
				await tv.page.waitForTimeout(100);
			}
			expect(
				heard.flat().filter((src) => src.includes(anaMedia)),
				"the skipped song played on under Bo's card"
			).toEqual([]);
			await expect.poll(async () => (await playingSrc()).join(), { timeout: 20_000 }).toContain(boMedia);
			expect(await mediaErrorsOf(tv.page)).toEqual([]);
			expect(tv.sent.ended, 'an ended frame named a song that never played out').toEqual([]);
		} finally {
			await mix.stop();
		}
	});
}
