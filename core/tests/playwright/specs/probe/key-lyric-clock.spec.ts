// #4274: a key change moves the song, never the lyrics. The shifter delays the song by one SHIFTER_DELAY at every key,
// key 0 too, and the lyrics' clock takes that delay once; main delayed only the keys, so the lyrics stepped back
// 24-41 ms on leaving key 0 and forward again on coming back.
//
// The singer moves the key with real presses on their Key and guide sheet, 0 -> +2 -> -2 -> 0, inside the fake
// worker's nine timed lines. Every frame, the TV records the current line's wipe position (its animation's
// currentTime plus the line's start: the lyric clock as drawn) and the frame's own time, and every ratio the page
// sends the shifter. Lyric clock minus frame time, averaged over each key, must match key 0's. The TV re-follows the
// room clock on every room update, a frame and now and then 40-60 ms (#4331), so the bar is on the mean over +2 and
// -2 together: under 20 ms off key 0's (the fix: -2 to +12 ms over four runs; main: -30 and -39).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, transportTap } from '../../world/actors';
import { awaitMaster, serverPlayback, singTrack, tapStage, TRACKS } from './audio-probe-support';

const SHEET = '[data-region="sound-sheet"]';
/** The fake worker's lines, one word each, line i from 0.8 i s for 0.7 s (world/workers.ts). */
const WORDS = ['Sing', 'along', 'with', 'the', 'tone', 'now', 'here', 'we', 'go'];
const LINE_SEC = 0.8;
const WIPE_MS = 700;
const serverKey = async (phone: Page) => (await serverPlayback(new URL(phone.url()).origin)).state.keyShift;

type Sample = { t: number; line: string; ms: number | null };

/** Installed before the TV loads: a frame's wipe position and time, and each ratio sent to the shifter. */
function sampler() {
	const w = window as unknown as { __s: Sample[]; __k: { t: number; ratio: number }[] };
	w.__s = [];
	w.__k = [];
	let wrapped = false;
	const tick = (ts: number) => {
		const g = (globalThis as { encStageAudio?: { shifter: AudioWorkletNode | null } }).encStageAudio;
		if (g?.shifter && !wrapped) {
			wrapped = true;
			const port = g.shifter.port;
			const post = port.postMessage.bind(port);
			port.postMessage = (m: { ratio?: number }) => {
				if (typeof m?.ratio === 'number') w.__k.push({ t: performance.now(), ratio: m.ratio });
				return post(m);
			};
		}
		const cur = document.querySelector('[data-screen="T-04"] .ly[data-role="cur"]');
		const a = cur?.querySelector('.ly-wipe')?.getAnimations()[0];
		w.__s.push({ t: ts, line: cur?.textContent?.trim() ?? '', ms: a ? Number(a.currentTime) : null });
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
}

test('#4274: across 0 -> +2 -> -2 -> 0 the lyrics keep key 0 timing', async ({ world }, info) => {
	test.setTimeout(240_000);
	// Long enough that the song never ends inside the test (p3-key-shift, #2210).
	const worker = await startFakeWorker(world, { seconds: 240 });
	try {
		const phone = await world.openPhone('KeyClockSinger');
		await openBrowseFromHome(phone);
		await singTrack(phone, world.baseURL, TRACKS.caroline);
		const tv = await world.openTv({ init: sampler });
		await awaitMaster(tv);
		await tapStage(tv);
		if (new URL(phone.url()).pathname !== '/turn') await phone.goto('/turn');
		await phone
			.locator('[data-turn-screen="singing"]')
			.getByRole('button', { name: 'Key and guide' })
			.click({ timeout: 30_000 });
		const sheet = phone.locator(SHEET);
		await expect(sheet).toBeVisible();

		// From the top, so every change lands inside the nine timed lines.
		await transportTap(phone, 'restart');
		const t0 = await tv.evaluate(() => performance.now());
		await expect(tv.locator('[data-screen="T-04"] .ly[data-role="cur"]')).toContainText('Sing', { timeout: 5000 });
		const tvKey = () =>
			tv.evaluate(() => {
				const k = (window as unknown as { __k: { ratio: number }[] }).__k;
				return k.length ? Math.round(12 * Math.log2(k[k.length - 1].ratio)) : 0;
			});
		const press = async (name: 'Key up' | 'Key down', to: number) => {
			await sheet.getByRole('button', { name }).click();
			await expect.poll(() => serverKey(phone), { timeout: 4000, intervals: [50] }).toBe(to);
			// And on the shifter: keys within SHIFT_SETTLE_MS of the last go as one, the newest (#5558).
			await expect.poll(tvKey, { timeout: 4000, intervals: [20] }).toBe(to);
		};
		const at = async (sec: number) => {
			const now = await tv.evaluate(() => performance.now());
			await tv.waitForTimeout(Math.max(0, t0 + sec * 1000 - now));
		};
		await at(1.3);
		for (const k of [1, 2]) await press('Key up', k);
		await at(3.0);
		for (const k of [1, 0, -1, -2]) await press('Key down', k);
		await at(5.0);
		for (const k of [-1, 0]) await press('Key up', k);
		await at(7.4);

		const { s, k } = await tv.evaluate(() => {
			const w = window as unknown as { __s: Sample[]; __k: { t: number; ratio: number }[] };
			return { s: w.__s, k: w.__k };
		});
		await info.attach('lyric-clock.json', { body: JSON.stringify({ t0, s, k }), contentType: 'application/json' });
		const semis = (r: number) => Math.round(12 * Math.log2(r));
		// The page sent the shifter every key the singer pressed through.
		expect(k.map((m) => semis(m.ratio))).toEqual([1, 2, 1, 0, -1, -2, -1, 0]);
		const keyAt = (t: number) => k.reduce((key, m) => (m.t <= t ? semis(m.ratio) : key), 0);
		// Inside each line's wipe only, from 0.3 s after the restart (the seek settles).
		const byKey = new Map<number, number[]>();
		for (const x of s) {
			const i = WORDS.indexOf(x.line.split(/\s+/)[0] ?? '');
			if (i < 0 || x.ms == null || x.ms <= 0 || x.ms >= WIPE_MS || x.t < t0 + 300) continue;
			const key = keyAt(x.t);
			byKey.set(key, [...(byKey.get(key) ?? []), LINE_SEC * i + x.ms / 1000 - x.t / 1000]);
		}
		const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
		for (const key of [0, 2, -2])
			expect(byKey.get(key)?.length ?? 0, `frames sampled at key ${key}`).toBeGreaterThan(30);
		const zero = mean(byKey.get(0)!);
		const off = { '+2': (mean(byKey.get(2)!) - zero) * 1000, '-2': (mean(byKey.get(-2)!) - zero) * 1000 };
		console.log(`lyric clock vs key 0: +2 ${off['+2'].toFixed(1)} ms, -2 ${off['-2'].toFixed(1)} ms`);
		expect(Math.abs((off['+2'] + off['-2']) / 2), `lyrics off key 0's timing: ${JSON.stringify(off)}`).toBeLessThan(20);
	} finally {
		await worker.stop();
	}
});
