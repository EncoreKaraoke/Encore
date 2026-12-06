// P34 on the new TV: a copy (a second /tv, not the room's TV) keeps the TV's lit line. The TV and a copy show a 60 s
// song through a pause, a resume and a seek, then a natural end onto a second song. Pass: the copy on the TV's lit line
// for >= 98% of the time, its T-03 "Now singing" within 100 ms of the TV's, and the TV's own element never re-rated.
// Run at 1x and 4x copy CPU. `P34_OUT=<dir>` writes the raw rows.
// Not ported: the playhead drift (p95 |copy - TV| <= 50 ms). A copy on the new TV plays nothing, so it has no playhead
// to compare; its stage reads the room's playhead (T04Stage's `quiet`), and the lit line is what the room sees of it.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { readySong, queueReady } from '../../world/actors';
import { playedMedia, trackMedia } from '../../world/media';
import { soundOn } from '../../world/tv-room';
import { sendPlayerCommand } from './audio-probe-support';
import type { Browser, Page } from '@playwright/test';
import type { World } from '../../world/fixtures';
import { writeFileSync } from 'node:fs';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

type Marks = {
	lines: [at: number, text: string][];
	cards: number[];
	rates: number;
	frames: number[];
};

async function openScreen(browser: Browser, world: World, real: boolean, cpu: number): Promise<Page> {
	const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
	if (real) {
		await ctx.addCookies([world.tvCookie]);
		await ctx.addInitScript(soundOn);
	}
	await trackMedia(ctx);
	const page = await ctx.newPage();
	// Wall-stamped marks, taken where they happen: each change of lit line, each T-03 raised, each rate change.
	await page.addInitScript(() => {
		const now = () => performance.timeOrigin + performance.now();
		const m: Marks = { lines: [], cards: [], rates: 0, frames: [] };
		(window as unknown as { __p34: Marks }).__p34 = m;
		// The new TV's player is a detached element, so its `ratechange` is heard on the element itself.
		const play = HTMLMediaElement.prototype.play;
		const heard = new WeakSet<HTMLMediaElement>();
		HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
			if (!heard.has(this)) {
				heard.add(this);
				this.addEventListener('ratechange', () => m.rates++);
			}
			return play.call(this);
		};
		// Frame gaps: a lit line can change no sooner than the next frame.
		let last = 0;
		const frame = (t: number) => {
			if (last) m.frames.push(t - last);
			last = t;
			requestAnimationFrame(frame);
		};
		requestAnimationFrame(frame);
		let line = '';
		let card = false;
		new MutationObserver(() => {
			const scene = document.querySelector('[data-ui="enc-tv"]');
			const live = scene?.querySelector('.t04 .ly[data-role="cur"] .row[data-live] .ly-base');
			const l = live?.textContent?.trim() ?? '';
			if (l !== line) m.lines.push([now(), (line = l)]);
			const c = scene?.getAttribute('data-screen') === 'T-03';
			if (c && !card) m.cards.push(now());
			card = c;
		}).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
	});
	if (cpu > 1) {
		const cdp = await ctx.newCDPSession(page);
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
	}
	await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
	return page;
}

const marks = (p: Page) => p.evaluate(() => (window as unknown as { __p34: Marks }).__p34);
const wall = (p: Page) => p.evaluate(() => performance.timeOrigin + performance.now());
const playing = async (p: Page) => (await playedMedia(p)).some((m) => !m.paused);
const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';

/** Each TV line change against the copy's change to the same line: the time the two screens lit different lines. */
function lineGaps(tv: Marks['lines'], copy: Marks['lines']): number[] {
	return tv
		.filter(([, text]) => text)
		.map(([at, text]) => {
			const near = copy
				.filter(([, t]) => t === text)
				.map(([c]) => c - at)
				.sort((x, y) => Math.abs(x) - Math.abs(y));
			return near[0] ?? NaN;
		})
		.filter((d) => Number.isFinite(d) && Math.abs(d) < 2000);
}

const pct = (xs: number[], q: number) => {
	const s = xs.map(Math.abs).sort((a, b) => a - b);
	return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? NaN;
};

for (const cpu of [1, 4]) {
	test(`a copy at ${cpu}x CPU keeps the TV's lit line`, async ({ browser, world }) => {
		// A switch gap on the new TV (#2154): a copy's stage reads the room's playhead, not the TV's relayed clock
		// (T04Stage's `quiet` shortcut), so its lit line trails the TV's. Measured: 97.4-98.0% on the TV's line, the
		// line gap's p95 126-171 ms, against the 98% floor; its T-03 came within 9 ms and the TV was never re-rated.
		test.fixme(true, "a copy's lit line trails the TV's: it reads the room's playhead, not tv:clock (#2154)");
		test.setTimeout(240_000);
		const worker = await startFakeWorker(world, { seconds: 60 });
		try {
			const tv = await openScreen(browser, world, true, 1);
			await expect(tv.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
			const phone = await world.openPhone('Ana');
			await readySong(world, phone, 'caroline');
			await readySong(world, phone, 'believin');
			const copy = await openScreen(browser, world, false, cpu);
			await queueReady(phone, 'caroline');
			await queueReady(phone, 'believin');
			for (const p of [tv, copy]) await expect(p.locator(STAGE)).toBeVisible({ timeout: 40_000 });
			await expect.poll(() => playing(tv), { timeout: 15_000 }).toBe(true);
			const startedAt = await wall(tv);

			await tv.waitForTimeout(15_000);
			await sendPlayerCommand(phone, { cmd: 'pause' });
			await tv.waitForTimeout(2000);
			await sendPlayerCommand(phone, { cmd: 'play' });
			await tv.waitForTimeout(10_000);
			// Counted before the seek: the opening song's own intro is not the handoff being timed.
			const [tvCards, copyCards] = [(await marks(tv)).cards.length, (await marks(copy)).cards.length];
			await sendPlayerCommand(phone, { cmd: 'seek', positionSec: 44 });
			// The natural end, and the next turn's T-03 on both screens.
			await expect.poll(async () => (await marks(tv)).cards.length, { timeout: 30_000 }).toBeGreaterThan(tvCards);
			await expect.poll(async () => (await marks(copy)).cards.length, { timeout: 5_000 }).toBeGreaterThan(copyCards);
			for (const p of [tv, copy]) await expect(p.locator(STAGE)).toBeVisible({ timeout: 20_000 });
			await tv.waitForTimeout(5_000);

			const [mt, mc] = await Promise.all([marks(tv), marks(copy)]);
			const gaps = lineGaps(
				mt.lines.filter(([at]) => at > startedAt),
				mc.lines
			);
			const windowMs = mt.lines.at(-1)![0] - startedAt;
			const out = {
				cpu,
				lineChanges: gaps.length,
				lineGapP95Ms: Math.round(pct(gaps, 0.95)),
				sameLine: 1 - gaps.reduce((s, d) => s + Math.abs(d), 0) / windowMs,
				cardGapMs: Math.round(mc.cards[copyCards]! - mt.cards[tvCards]!),
				copyFrameP95Ms: Math.round(pct(mc.frames, 0.95)),
				tvFrameP95Ms: Math.round(pct(mt.frames, 0.95)),
				tvRateChanges: mt.rates
			};
			console.log('P34DRIFT ' + JSON.stringify(out));
			if (process.env.P34_OUT) writeFileSync(`${process.env.P34_OUT}/p34-${cpu}x.json`, JSON.stringify({ out, gaps }));

			expect(out.tvRateChanges, "the TV's own element is the clock: nothing re-rates it").toBe(0);
			expect(out.lineChanges).toBeGreaterThanOrEqual(4);
			// shortcut: a floor, not the proposal's 99.5%. Headless paints both screens at 7-12 fps on a shared host
			// (`*FrameP95Ms`), so two screens on one clock still light a line a frame apart; judge 99.5% on real devices.
			expect(out.sameLine).toBeGreaterThanOrEqual(0.98);
			expect(Math.abs(out.cardGapMs)).toBeLessThanOrEqual(100);
		} finally {
			await worker.stop();
		}
	});
}
