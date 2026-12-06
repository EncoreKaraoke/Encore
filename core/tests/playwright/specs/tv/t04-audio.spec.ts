// ENC-TVS-604 slice 2: the new TV plays the song, and the audio is real (docs/E2E.md#proving-audio). The fixture
// stage's file is routed to a 440 Hz tone this spec writes, so what the room hears is known to the hertz, and the
// fixture build's analyser after the shifter is the ear: decoded bytes climb, the output is not silent, its pitch is
// 440 Hz in key and 2 semitones up at +2, and a stalled stream shows Catching up, reloads and plays on.
import type { Browser, Page, Route } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';
import { TV_VIEWPORT } from '../../world/tv';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';
const A4 = 440;
const WAV = tone({ seconds: 240, hz: [A4], rate: 22050, amp: 0.4 });
const serve = (route: Route) => serveAudio(route, WAV);

async function open(browser: Browser, baseURL: string, q: string, route: (r: Route) => unknown = serve) {
	const ctx = await browser.newContext({ baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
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

// Straight onto T-04 (`at=theo`): the path with no intro, where T-04's first `update` builds the graph itself.
test('the song is real: decoded bytes climb, the output is not silent, and it is 440 Hz in key', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		const ear = await audible(page);
		expect(ear.rms, 'not silent').toBeGreaterThan(0.02);
		// One analyser bin is under 6 Hz at 8192 points.
		expect(Math.abs(ear.peakHz - A4)).toBeLessThan(8);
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
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	try {
		const page = await ctx.newPage();
		await page.route('**/media/fixture/stage.wav', serve);
		// No gesture and no relaxed autoplay policy: the context the graph is built on may still be suspended.
		await page.goto('/tv?ui=next&at=crowd3&state=T-03');
		await expect(page.locator('[data-ui="enc-tv"][data-screen="T-03"]')).toBeVisible();
		await expect.poll(() => page.evaluate(() => 'encStageAudio' in globalThis)).toBe(true);
		expect(await listen(page), 'nothing plays during the intro').toMatchObject({ paused: true, time: 0 });
		await expect(page.locator(STAGE)).toBeVisible({ timeout: 15_000 });
		await resumeStageAudio(page);
		const ear = await audible(page);
		expect(ear.rms, 'not silent').toBeGreaterThan(0.02);
		expect(Math.abs(ear.peakHz - A4)).toBeLessThan(8);
	} finally {
		await ctx.close();
	}
});

test('TV-34: at key +2 the audio is two semitones up, in tune, at the same tempo', async ({ browser, world }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&state=T-04/key-up');
	try {
		const ear = await audible(page);
		const want = A4 * 2 ** (2 / 12);
		expect(ear.rms, 'not silent').toBeGreaterThan(0.02);
		expect(Math.abs(ear.peakHz - want) / want, `${ear.peakHz.toFixed(1)} Hz, want ${want.toFixed(1)}`).toBeLessThan(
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
			const ear = await listen(page);
			if (!s || !ear) return Infinity;
			return Math.abs(ear.time - (s.positionSec + (Date.now() - Date.parse(s.positionAt)) / 1000));
		};
		await expect.poll(off, { timeout: 8_000, message: "on the room's playhead" }).toBeLessThan(0.5);
		await audible(page);
		expect(await off(), 'still on it, playing on').toBeLessThan(0.5);
	} finally {
		await ctx.close();
	}
});

test("TV-43: hiding the page suspends the song's own audio context; shown again, it resumes and plays on", async ({
	browser,
	world
}) => {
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
		// The lifecycle reaches the context the song is playing through, not a clock of its own.
		await expect.poll(state, { timeout: 3_000 }).toBe('suspended');
		await show(false);
		await expect.poll(state, { timeout: 3_000 }).toBe('running');
		const ear = await audible(page);
		expect(ear.rms, 'not silent after the resume').toBeGreaterThan(0.02);
	} finally {
		await ctx.close();
	}
});

test('a `stalled` fetch while the song plays on from its buffer reloads nothing and shows no Catching up', async ({
	browser,
	world
}) => {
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
	// Mid-song, not a cold start: each answer before the stall is only ~3 s of the song from where it was asked, and
	// once some has played the next range hangs (a stalled network). A first fetch with nothing in is left to land
	// (R2-H2, wont-play), so bytes come first. The reload the watchdog then asks for is served whole.
	const part = Math.floor((WAV.length * 3) / 240 / 4) * 4;
	let served = 0;
	let hung = false;
	let reloads = 0;
	const stall = async (route: Route) => {
		const from = Number(/bytes=(\d+)-/.exec(route.request().headers()['range'] ?? '')?.[1] ?? 0);
		if (hung) {
			reloads += 1;
			return serve(route);
		}
		if (served < 2 || from < part) {
			served += 1;
			const end = Math.min(from + part, WAV.length) - 1;
			return route.fulfill({
				status: 206,
				contentType: 'audio/wav',
				headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${end}/${WAV.length}` },
				body: WAV.subarray(from, end + 1)
			});
		}
		hung = true;
		await new Promise((r) => setTimeout(r, 15_000));
		return route.abort().catch(() => {});
	};
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo', stall);
	const failed: string[] = [];
	page.on('websocket', (ws) =>
		ws.on('framesent', (f) => void (String(f.payload).includes('"failed"') && failed.push(String(f.payload))))
	);
	// `load()` is called only by the watchdog's one retry (setting `src` is not it).
	await page.evaluate(() => {
		const w = globalThis as unknown as { loads: number };
		w.loads = 0;
		const load = HTMLMediaElement.prototype.load;
		HTMLMediaElement.prototype.load = function () {
			w.loads += 1;
			return load.call(this);
		};
	});
	const loads = () => page.evaluate(() => (globalThis as unknown as { loads: number }).loads);
	try {
		// The first bytes are in (decoded ahead at once, so not `audible`'s climb).
		await expect.poll(async () => (await listen(page))?.decoded ?? 0, { timeout: 10_000 }).toBeGreaterThan(0);
		// They run out, then Catching up within the watchdog's 1 s.
		await expect(page.locator(`${STAGE} .tag`)).toContainText('Catching up', { timeout: 8_000 });
		expect(hung, 'the stall came after the first bytes').toBe(true);
		// The watchdog's reload, 4 s into the stall, and the song plays on from it.
		await expect.poll(loads, { timeout: 6_000, message: 'reloaded at 4 s' }).toBe(1);
		await audible(page);
		expect(await loads(), 'reloaded once').toBe(1);
		expect(reloads, 'the reload fetched again').toBeGreaterThan(0);
		await expect(page.locator(`${STAGE} .tag`)).toHaveCount(0, { timeout: 3_000 });
		expect(failed).toEqual([]);
	} finally {
		await ctx.close();
	}
});
