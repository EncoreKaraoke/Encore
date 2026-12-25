// #3586: the singer's phone (G-24 Singing: its lyric and progress) keeps to what the room hears, the TV's audio,
// through a whole song: playing, a pause and its resume, a seek, the phone's tab hidden and back, and its socket
// dropping and coming back. The phone's own clock is set 2 s fast, as a phone's often is: the phone must time the
// room's playhead on core's clock, not its own.
import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { playedMedia, trackMedia } from '../../world/media';
import { sendPlayerCommand } from './audio-probe-support';

const SONG_SEC = 70;
// The fixture's songs are 8 s; this one is long enough for every step, its catalogue length the audio's.
test.use({
	demoLibrary: [[...DEMO_LIBRARY, { file: 'sync-anthem.wav', seconds: SONG_SEC, hz: [220] }], { scope: 'test' }]
});

const STAGE = 'main.scene[data-screen="T-04"]';
const SINGING = '[data-turn-screen="singing"]';
/** How far the phone may be from the TV's audio. Its card ticks 4 times a second (Singing.svelte) and the TV reports
 *  about as often, so this is two ticks with room for a socket's latency. */
const TOLERANCE_SEC = 0.5;
const PHONE_SKEW_MS = 2_000;

async function openRoomTv(ctx: BrowserContext, cookie: Parameters<BrowserContext['addCookies']>[0][number]) {
	await ctx.addCookies([cookie]);
	await ctx.addInitScript(soundOn);
	await trackMedia(ctx);
	const page = await ctx.newPage();
	await page.goto('/tv?ui=next');
	return page;
}

/** The phone's clock, `ms` fast: `Date.now` and `new Date()` both, before the app runs. */
const fastClock = (ms: number) => {
	const real = Date.now.bind(Date);
	class Fast extends Date {
		constructor(...a: [] | [string | number | Date]) {
			if (a.length === 0) super(real() + ms);
			else super(a[0]);
		}
		static now() {
			return real() + ms;
		}
	}
	(globalThis as { Date: DateConstructor }).Date = Fast as unknown as DateConstructor;
};

const setHidden = (page: Page, hidden: boolean) =>
	page.evaluate((hidden) => {
		Object.defineProperty(document, 'visibilityState', {
			configurable: true,
			get: () => (hidden ? 'hidden' : 'visible')
		});
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
		document.dispatchEvent(new Event('visibilitychange'));
	}, hidden);

/** When the phone last wrote its progress bar, on its own `performance` clock (the skew is on `Date` only). */
const watchBar = () => {
	const w = window as unknown as { __barAt?: number };
	new MutationObserver((ms) => {
		if (ms.some((m) => (m.target as Element).matches('.progress i'))) w.__barAt = performance.now();
	}).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
};

/** The phone's place in the song: its progress bar's share of the song's length, plus, while playing, the time since
 *  the bar was last written. #4418: the phone writes it at a line's start or the time's next second, not on a tick. */
const phoneSec = (phone: Page, playing: boolean) =>
	phone.evaluate(
		({ sel, len, playing }) => {
			const p = Number(getComputedStyle(document.querySelector(`${sel} .progress i`)!).getPropertyValue('--p')) * len;
			const at = (window as unknown as { __barAt?: number }).__barAt;
			return p + (playing && at !== undefined ? (performance.now() - at) / 1000 : 0);
		},
		{ sel: SINGING, len: SONG_SEC, playing }
	);

test('the singer’s phone keeps within 0.5 s of the TV’s audio through play, pause, seek, hidden and a reconnect', async ({
	browser,
	world
}) => {
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world, { seconds: SONG_SEC });
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	const worst: Record<string, number> = {};
	try {
		const theo = await world.openPhone('Theo');
		await theo.addInitScript(fastClock, PHONE_SKEW_MS);
		await theo.addInitScript(watchBar);
		await theo.reload();
		const tv = await openRoomTv(ctx, world.tvCookie);
		await readySong(world, theo, 'anthem');
		await queueReady(theo, 'anthem');
		await expect(tv.locator(STAGE)).toBeVisible({ timeout: 60_000 });
		// The phone shows the You're up banner, not a move to `/turn` (ENC-NGSH-003); the banner may be gone by now.
		await theo.goto('/turn');
		await expect(theo.locator(SINGING)).toBeVisible({ timeout: 30_000 });
		const tvAt = async () => (await playedMedia(tv))[0] ?? null;
		await expect.poll(async () => (await tvAt())?.currentTime ?? 0, { timeout: 30_000 }).toBeGreaterThan(1);

		/** `ms` of samples, 3 a second: the phone's place against the TV's audio, read just before it. */
		const watch = async (phase: string, ms: number) => {
			const end = Date.now() + ms;
			while (Date.now() < end) {
				const t0 = Date.now();
				const media = await tvAt();
				const p = await phoneSec(theo, !!media && !media.paused);
				const tvSec = media ? media.currentTime + (media.paused ? 0 : (Date.now() - t0) / 1000) : 0;
				worst[phase] = Math.max(worst[phase] ?? 0, Math.abs(p - tvSec));
				await theo.waitForTimeout(330);
			}
		};

		await watch('playing', 6_000);
		await sendPlayerCommand(theo, { cmd: 'pause' });
		await expect.poll(async () => (await tvAt())?.paused).toBe(true);
		await theo.waitForTimeout(500);
		await watch('paused', 2_000);
		await sendPlayerCommand(theo, { cmd: 'play' });
		await expect.poll(async () => (await tvAt())?.paused).toBe(false);
		await theo.waitForTimeout(1_000);
		await watch('resumed', 4_000);
		await sendPlayerCommand(theo, { cmd: 'seek', positionSec: 30 });
		await expect.poll(async () => (await tvAt())?.currentTime ?? 0).toBeGreaterThan(29);
		await theo.waitForTimeout(1_000);
		await watch('seeked', 4_000);
		await setHidden(theo, true);
		await theo.waitForTimeout(3_000);
		await setHidden(theo, false);
		await theo.waitForTimeout(500);
		await watch('back in view', 3_000);
		await theo.context().setOffline(true);
		await theo.waitForTimeout(2_000);
		await theo.context().setOffline(false);
		await theo.waitForTimeout(3_000);
		await watch('reconnected', 4_000);
		// To near the end, for the song's last stretch.
		await sendPlayerCommand(theo, { cmd: 'seek', positionSec: SONG_SEC - 8 });
		await expect.poll(async () => (await tvAt())?.currentTime ?? 0).toBeGreaterThan(SONG_SEC - 9);
		await theo.waitForTimeout(1_000);
		await watch('last stretch', 4_000);
	} finally {
		console.log(`#3586 phone vs TV, worst |Δ| s: ${JSON.stringify(worst)}`);
		await ctx.close();
		await worker.stop();
	}
	for (const [phase, sec] of Object.entries(worst))
		expect(sec, `${phase}: phone vs TV (s)`).toBeLessThan(TOLERANCE_SEC);
});
