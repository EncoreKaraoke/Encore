// ENC-TVS-604 slice 2: the new TV plays the song, and the audio is real (docs/E2E.md#proving-audio). The fixture
// stage's file is routed to a 440 Hz tone this spec writes, so what the room hears is known to the hertz, and the
// fixture build's analyser after the shifter is the ear: decoded bytes climb, the output is not silent, its pitch is
// 440 Hz in key and 2 semitones up at +2, and a stalled stream shows Catching up, reloads and plays on.
import type { Browser, Page, Route } from '@playwright/test';
import type { LyricDoc } from '$lib/contract';
import { test, expect } from '../../world/fixtures';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/sound-on';
import { needsTvBranch, TV_BRANCHES } from '../../world/tv-branches';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });
// The ear is stageAudio's graph (`encStageAudio`), which an ENCORE_TV_FIXTURES=0 build leaves out: the tests that
// listen to it skip there (#3785), and the stream watchdog's two run.
const ear = () => needsTvBranch('encStageAudio');

const STAGE = 'main.scene[data-screen="T-04"]';
const A4 = 440;
const WAV = tone({ seconds: 240, hz: [A4], rate: 22050, amp: 0.4 });
const serve = (route: Route) => serveAudio(route, WAV);

async function open(browser: Browser, baseURL: string, q: string, route: (r: Route) => unknown = serve) {
	const ctx = await browser.newContext({ baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	await ctx.addInitScript(soundOn);
	const page = await ctx.newPage();
	await page.route('**/media/fixture/stage.wav', route);
	await page.goto(`/tv?ui=next&${q}`);
	await expect(page.locator(STAGE)).toBeVisible();
	await resumeStageAudio(page);
	return { ctx, page };
}

type Ear = { decoded: number; rms: number; peakHz: number; time: number; paused: boolean };

/** What the room hears now: decoded bytes so far, the output's RMS and its loudest frequency (after the shifter). */
const listen = (page: Page): Promise<Ear | null> =>
	page.evaluate(() => {
		const a = (globalThis as { encStageAudio?: { ctx: AudioContext; tap: AnalyserNode; el: HTMLAudioElement } })
			.encStageAudio;
		if (!a) return null;
		const time = new Float32Array(a.tap.fftSize);
		a.tap.getFloatTimeDomainData(time);
		const freq = new Float32Array(a.tap.frequencyBinCount);
		a.tap.getFloatFrequencyData(freq);
		let peak = 0;
		for (let i = 1; i < freq.length; i++) if (freq[i]! > freq[peak]!) peak = i;
		return {
			decoded: (a.el as HTMLAudioElement & { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount ?? 0,
			rms: Math.sqrt(time.reduce((s, v) => s + v * v, 0) / time.length),
			peakHz: (peak * a.ctx.sampleRate) / a.tap.fftSize,
			time: a.el.currentTime,
			paused: a.el.paused
		};
	});

/** Decoded bytes must climb over ~1.5 s while the screen says the song plays: a rate, not a moment. */
async function audible(page: Page): Promise<Ear> {
	await expect.poll(async () => (await listen(page))?.decoded ?? 0, { timeout: 10_000 }).toBeGreaterThan(0);
	const a = (await listen(page))!;
	await page.waitForTimeout(1500);
	const b = (await listen(page))!;
	expect(b.decoded, 'decoded bytes climb').toBeGreaterThan(a.decoded);
	expect(b.time, 'the element plays on').toBeGreaterThan(a.time);
	return b;
}

/** The song plays on: `audible` on a build with the ear; without it (ENCORE_TV_FIXTURES=0), the progress fill runs,
 *  which follows the song clock. shortcut: no decoded bytes or RMS there; the ear's own tests cover those. */
async function playsOn(page: Page): Promise<void> {
	if (TV_BRANCHES) return void (await audible(page));
	const fill = page.locator(`${STAGE} [data-tv-header] .fill`);
	await expect
		.poll(() => fill.evaluate((el) => el.getAnimations()[0]?.playState ?? 'none'), { timeout: 10_000 })
		.toBe('running');
}

// Straight onto T-04 (`at=theo`): the path with no intro, where T-04's first `update` builds the graph itself.
test('the song is real: decoded bytes climb, the output is not silent, and it is 440 Hz in key', async ({
	browser,
	world
}) => {
	ear();
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		const heard = await audible(page);
		expect(heard.rms, 'not silent').toBeGreaterThan(0.02);
		// One analyser bin is under 6 Hz at 8192 points.
		expect(Math.abs(heard.peakHz - A4)).toBeLessThan(8);
		// The lyrics read the song clock the audio drives: a line is lit and moving.
		await expect(page.locator(`${STAGE} .ly[data-role="cur"] .ly-wipe`)).toHaveCount(2, { timeout: 5_000 });
	} finally {
		await ctx.close();
	}
});

// #2154: T-04 goes when the room drains or skips onto the next song's intro (T-03), and its player is the page's, so
// nothing on T-04 can stop it. The room's song changing must, or the old song plays on under the next screen.
for (const [what, to] of [
	['the room drains mid-song', { at: 'doors' }],
	['a skip onto the next song', { at: 'theo', state: 'T-03' }]
] as const) {
	test(`${what}: T-04 goes and the song stops with it`, async ({ browser, world }) => {
		ear();
		const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
		try {
			await audible(page);
			const res = await fetch(`${world.baseURL}/api/dev/fixture`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', origin: world.baseURL },
				body: JSON.stringify(to)
			});
			expect(res.status).toBe(200);
			await expect(page.locator(STAGE)).toHaveCount(0);
			await expect.poll(async () => (await listen(page))?.paused, { message: 'the song plays on' }).toBe(true);
			const a = (await listen(page))!;
			await page.waitForTimeout(1500);
			expect((await listen(page))!.decoded, 'nothing decodes on the next screen').toBe(a.decoded);
		} finally {
			await ctx.close();
		}
	});
}

test('#3077: on the intro the graph is built and plays nothing; T-04 then plays it and the room hears it', async ({
	browser,
	world
}) => {
	ear();
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	try {
		const page = await ctx.newPage();
		await page.route('**/media/fixture/stage.wav', serve);
		// No gesture and no relaxed autoplay policy: the context the graph is built on may still be suspended.
		await page.goto('/tv?ui=next&at=crowd3&state=T-03');
		await expect(page.locator('main.scene[data-screen="T-03"]')).toBeVisible();
		await expect.poll(() => page.evaluate(() => 'encStageAudio' in globalThis)).toBe(true);
		expect(await listen(page), 'nothing plays during the intro').toMatchObject({ paused: true, time: 0 });
		await expect(page.locator(STAGE)).toBeVisible({ timeout: 15_000 });
		await resumeStageAudio(page);
		const heard = await audible(page);
		expect(heard.rms, 'not silent').toBeGreaterThan(0.02);
		expect(Math.abs(heard.peakHz - A4)).toBeLessThan(8);
	} finally {
		await ctx.close();
	}
});

test('TV-34: at key +2 the audio is two semitones up, in tune, at the same tempo', async ({ browser, world }) => {
	ear();
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&state=T-04/key-up');
	try {
		const heard = await audible(page);
		const want = A4 * 2 ** (2 / 12);
		expect(heard.rms, 'not silent').toBeGreaterThan(0.02);
		expect(Math.abs(heard.peakHz - want) / want, `${heard.peakHz.toFixed(1)} Hz, want ${want.toFixed(1)}`).toBeLessThan(
			0.015
		);
		// The tempo holds: the element still plays at rate 1, so 1.5 s of song took 1.5 s.
		const t0 = (await listen(page))!.time;
		await page.waitForTimeout(2000);
		expect((await listen(page))!.time - t0).toBeGreaterThan(1.7);
	} finally {
		await ctx.close();
	}
});

// #5645: a TV that can't shift live hears a key set mid-song once a worker has made it, as a new file under the same
// turn. The ear is read every 10 ms over its last 1024 samples (~21 ms), so a gap as short as a reload's shows.
test('#5645: a made key swapped in mid-song fades across with no gap, and the song plays on in the new key', async ({
	browser,
	world
}) => {
	ear();
	const up = A4 * 2 ** (2 / 12);
	const made = tone({ seconds: 240, hz: [up], rate: 22050, amp: 0.4 });
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		await page.route('**/media/fixture/stage-made.wav', (r) => serveAudio(r, made));
		await audible(page);
		const which = () =>
			page.evaluate(() => (globalThis as { encStageAudio?: { el: HTMLAudioElement } }).encStageAudio!.el.dataset.was);
		await page.evaluate(() => {
			(globalThis as { encStageAudio?: { el: HTMLAudioElement } }).encStageAudio!.el.dataset.was = 'old';
		});
		const watch = page.evaluate(
			() =>
				new Promise<number[]>((done) => {
					const a = (globalThis as { encStageAudio?: { tap: AnalyserNode } }).encStageAudio!;
					const buf = new Float32Array(a.tap.fftSize);
					const rms: number[] = [];
					const id = setInterval(() => {
						a.tap.getFloatTimeDomainData(buf);
						let s = 0;
						for (let i = buf.length - 1024; i < buf.length; i++) s += buf[i]! ** 2;
						rms.push(Math.sqrt(s / 1024));
					}, 10);
					setTimeout(() => (clearInterval(id), done(rms)), 4000);
				})
		);
		const res = await fetch(`${world.baseURL}/api/dev/fixture`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: world.baseURL },
			body: JSON.stringify({ at: 'theo', state: 'T-04/key-made' })
		});
		expect(res.status).toBe(200);
		const rms = await watch;
		expect(rms.length).toBeGreaterThan(200);
		// A linear fade between two unlike tones dips to √½ of the level at its middle (−3 dB); a gap would be near 0.
		const level = [...rms].sort((a, b) => a - b)[rms.length >> 1]!;
		const low = Math.min(...rms);
		expect(low / level, `quietest ${low.toFixed(3)} against ${level.toFixed(3)}`).toBeGreaterThan(0.6);
		await expect
			.poll(async () => Math.abs(((await listen(page))?.peakHz ?? 0) - up) / up, { timeout: 10_000 })
			.toBeLessThan(0.015);
		// The new file plays on the other element, which took over; not a reload of the old one.
		expect(await which(), 'the spare element took over').toBeUndefined();
		const heard = await audible(page);
		expect(heard.rms, 'not silent').toBeGreaterThan(0.02);
		await expect(page.locator(`${STAGE} .ly[data-role="cur"] .ly-wipe`)).toHaveCount(2);
	} finally {
		await ctx.close();
	}
});

test('T-14: the words-only copy runs the same lines but plays nothing: no player, no song fetched', async ({
	browser,
	world
}) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	try {
		const page = await ctx.newPage();
		let fetched = 0;
		await page.route('**/media/fixture/stage.wav', (r) => ((fetched += 1), serve(r)));
		await page.goto('/tv?ui=next&role=words&at=theo');
		await expect(page.locator('[data-screen-part="T-14"] .ly[data-role="cur"]').first()).toBeVisible();
		await page.waitForTimeout(1500);
		expect(await page.evaluate(() => 'encStageAudio' in globalThis)).toBe(false);
		expect(fetched).toBe(0);
	} finally {
		await ctx.close();
	}
});

test("TV-22: a TV whose clock runs 30 s ahead of the box still plays at the room's playhead", async ({
	browser,
	world
}) => {
	ear();
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	// The TV's own clock, both readings of it, 30 s ahead of the box's.
	await ctx.addInitScript(() => {
		const SKEW = 30_000;
		const now = Date.now.bind(Date);
		Date.now = () => now() + SKEW;
		const origin = performance.timeOrigin;
		Object.defineProperty(performance, 'timeOrigin', { get: () => origin + SKEW });
	});
	const page = await ctx.newPage();
	await page.route('**/media/fixture/stage.wav', serve);
	let stage: { positionSec: number; positionAt: string } | null = null;
	page.on('websocket', (ws) =>
		ws.on('framereceived', ({ payload }) => {
			if (typeof payload !== 'string' || !payload.startsWith('{"t":"snapshot"')) return;
			const now = (JSON.parse(payload) as { room: { now?: typeof stage } }).room.now;
			if (now) stage = now;
		})
	);
	await page.goto('/tv?ui=next&at=theo');
	await expect(page.locator(STAGE)).toBeVisible();
	await resumeStageAudio(page);
	try {
		// The first pongs give the page the box's time, and the song moves to the room's place; then it stays there.
		const off = async () => {
			const s = stage;
			const now = await listen(page);
			if (!s || !now) return Infinity;
			return Math.abs(now.time - (s.positionSec + (Date.now() - Date.parse(s.positionAt)) / 1000));
		};
		await expect.poll(off, { timeout: 8_000, message: "on the room's playhead" }).toBeLessThan(0.5);
		await audible(page);
		expect(await off(), 'still on it, playing on').toBeLessThan(0.5);
	} finally {
		await ctx.close();
	}
});

/** The lit row's wipe and the song's element, read together: the wipe's place (ms) and the element's (s). */
const wipeAndSong = (page: Page) =>
	page.evaluate(() => {
		const a = (globalThis as { encStageAudio?: { el: HTMLAudioElement } }).encStageAudio;
		const wipe = document
			.getAnimations()
			.find((x) => ((x.effect as KeyframeEffect | null)?.target as Element | null)?.classList.contains('ly-wipe'));
		const row = (wipe?.effect as KeyframeEffect | null)?.target ?? null;
		return {
			row: row?.textContent ?? null,
			wipeMs: wipe && wipe.playState === 'running' ? Number(wipe.currentTime) : null,
			songSec: a?.el.currentTime ?? 0
		};
	});

test('#3585: a hidden TV plays the song on, its context running; shown again, the lyrics run with it', async ({
	browser,
	world
}) => {
	ear();
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	// The page's visibility, as the lifecycle spec drives it: document.hidden and the event the lifecycle listens to.
	await ctx.addInitScript(() => {
		const w = window as unknown as { __hidden: boolean; __show: (h: boolean) => void };
		w.__hidden = false;
		Object.defineProperty(document, 'hidden', { get: () => w.__hidden });
		Object.defineProperty(document, 'visibilityState', { get: () => (w.__hidden ? 'hidden' : 'visible') });
		w.__show = (h) => {
			w.__hidden = h;
			document.dispatchEvent(new Event('visibilitychange'));
		};
	});
	const page = await ctx.newPage();
	await page.route('**/media/fixture/stage.wav', serve);
	// The song's words and their times, as the TV fetched them: where the lit row starts.
	let words: { word: string; start: number }[] = [];
	page.on('response', async (r) => {
		if (!/\/api\/tv\/turns\/[^/]+\/lyrics$/.test(new URL(r.url()).pathname)) return;
		const doc = (await r.json().catch(() => null)) as LyricDoc | null;
		words = (doc?.lines ?? []).flatMap((l) => l.words.map((w) => ({ word: w.text, start: w.startMs / 1000 })));
	});
	await page.goto('/tv?ui=next&at=theo');
	await expect(page.locator(STAGE)).toBeVisible();
	await resumeStageAudio(page);
	const state = () =>
		page.evaluate(() => (globalThis as { encStageAudio?: { ctx: AudioContext } }).encStageAudio?.ctx.state);
	const show = (hidden: boolean) =>
		page.evaluate((h) => (window as unknown as { __show: (h: boolean) => void }).__show(h), hidden);
	try {
		await audible(page);
		expect(await state()).toBe('running');
		await show(true);
		// TV-43 stops the drawing, never the song: the room still hears it while the tab is in the background.
		const hidden = await audible(page);
		expect(await state(), 'the context runs while hidden').toBe('running');
		expect(hidden.rms, 'not silent while hidden').toBeGreaterThan(0.02);
		const before = (await listen(page))!.time;
		await page.waitForTimeout(2_000);
		expect((await listen(page))!.time - before, 'the song advances while hidden').toBeGreaterThan(1.5);
		await show(false);
		const shown = await audible(page);
		expect(shown.rms, 'not silent once shown').toBeGreaterThan(0.02);
		// Shown again, the lit row is the one the song is in, and its wipe is at the song's place in it: the row starts
		// at its first word's time (the latest one at or before the song's place), and the wipe's `currentTime` is the
		// time since then (lyricsEngine's `rowMs`). The element leads the song clock by the output delay, within 250 ms.
		expect(words.length, 'the lyrics were fetched').toBeGreaterThan(0);
		const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
		await expect
			.poll(
				async () => {
					const now = await wipeAndSong(page);
					if (now.wipeMs === null || !now.row) return 'no lit wipe';
					const first = norm(now.row.trim().split(/\s+/)[0] ?? '');
					const starts = words.filter((w) => norm(w.word) === first && w.start <= now.songSec).map((w) => w.start);
					if (!starts.length) return `"${first}" is no word sung by ${now.songSec.toFixed(2)} s`;
					const off = Math.abs(now.wipeMs - (now.songSec - Math.max(...starts)) * 1000);
					return off < 250 ? 'at the song' : `${Math.round(off)} ms off the song`;
				},
				{ message: "the lit row's wipe against the song's place", timeout: 15_000 }
			)
			.toBe('at the song');
	} finally {
		await ctx.close();
	}
});

test('a `stalled` fetch while the song plays on from its buffer reloads nothing and shows no Catching up', async ({
	browser,
	world
}) => {
	ear();
	test.setTimeout(60_000);
	let asked = 0;
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo', (r) => ((asked += 1), serve(r)));
	try {
		await audible(page);
		const before = asked;
		const t0 = (await listen(page))!.time;
		await page.evaluate(() =>
			(globalThis as { encStageAudio?: { el: HTMLAudioElement } }).encStageAudio!.el.dispatchEvent(new Event('stalled'))
		);
		// Past the watchdog's 4 s reload: still the same fetch, never the tag, and the song kept going.
		for (let i = 0; i < 10; i++) {
			await page.waitForTimeout(500);
			await expect(page.locator(`${STAGE} .tag`)).toHaveCount(0);
		}
		expect(asked, 'no reload').toBe(before);
		expect((await listen(page))!.time - t0).toBeGreaterThan(4);
	} finally {
		await ctx.close();
	}
});

test('a stalled stream shows Catching up, reloads at 4 s and plays on; the song is never reported failed', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	// The song's first 12 s come in and it plays, then its next range hangs: a stalled network mid-song. The reload the
	// watchdog asks for is served whole. A stall before the element can start (a few seconds of WAV is not enough for
	// it) is a slow cold start, left to land (#3188), so the stall comes after the song has started.
	const END = 44 + 12 * 22050 * 2;
	let stalls = 0;
	let reloads = 0;
	const stall = async (route: Route) => {
		const from = Number(/bytes=(\d+)/.exec(route.request().headers()['range'] ?? '')?.[1] ?? 0);
		// A reload fetches from the top (then seeks to the room's playhead, a second range).
		if (stalls) {
			if (from === 0) reloads += 1;
			return serve(route);
		}
		if (from >= END) {
			stalls += 1;
			// Held well past the 4 s reload, so a slow host's reload still comes while the range hangs.
			await new Promise((r) => setTimeout(r, 30_000));
			return route.abort().catch(() => {});
		}
		return route.fulfill({
			status: 206,
			contentType: 'audio/wav',
			headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${END - 1}/${WAV.length}` },
			body: WAV.subarray(from, END)
		});
	};
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo', stall);
	const failed: string[] = [];
	page.on('websocket', (ws) =>
		ws.on('framesent', (f) => void (String(f.payload).includes('"failed"') && failed.push(String(f.payload))))
	);
	try {
		// The 12 s it has, then 1 s of stall.
		await expect(page.locator(`${STAGE} .tag`)).toContainText('Catching up', { timeout: 16_000 });
		expect(stalls, 'the stall came mid-song').toBe(1);
		// The watchdog's reload, 4 s into the stall; then the song plays on from it.
		await expect.poll(() => reloads, { timeout: 6_000, message: 'reloaded' }).toBe(1);
		await playsOn(page);
		expect(reloads, 'reloaded once').toBe(1);
		await expect(page.locator(`${STAGE} .tag`)).toHaveCount(0, { timeout: 3_000 });
		expect(failed).toEqual([]);
	} finally {
		await ctx.close();
	}
});

test("#3640: a seek whose range hangs holds the progress once Catching up shows; the fill doesn't run on", async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	// The song plays from the top; a range from 100 s on (the seek's) hangs.
	const HANG = 44 + 100 * 22050 * 2;
	const hang = async (route: Route) => {
		const from = Number(/bytes=(\d+)/.exec(route.request().headers()['range'] ?? '')?.[1] ?? 0);
		if (from < HANG) return serve(route);
		await new Promise((r) => setTimeout(r, 30_000));
		return route.abort().catch(() => {});
	};
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo', hang);
	const fill = page.locator(`${STAGE} [data-tv-header] .fill`);
	// Held (#3800): no animation, the fill still as an inline scaleX.
	const playState = () =>
		fill.evaluate(
			(el) => el.getAnimations()[0]?.playState ?? (el.style.transform.startsWith('scaleX(') ? 'held' : 'none')
		);
	try {
		await playsOn(page);
		expect(await playState()).toBe('running');
		// The room seeks to its last 15 s (the fixture door's `soon`), where the file never comes.
		const res = await page.request.post('/api/dev/fixture', { data: { at: 'theo', state: 'T-04/soon' } });
		expect(res.status()).toBe(200);
		await expect(page.locator(`${STAGE} .tag`)).toContainText('Catching up', { timeout: 6_000 });
		// Held as Catching up shows (1 s into the wait), well before the watchdog's reload at 4 s would hold it anyway.
		await expect.poll(playState, { timeout: 1_500, message: "the fill's animation, held with the song" }).toBe('held');
	} finally {
		await ctx.close();
	}
});
