// #2154 (the TV switch): only the room's TV plays. A second full-stage /tv in the room is a copy: it plays no media,
// builds no audio graph and sends no playhead (`tv:telemetry`), while the room's TV plays on. The seat rule is
// docs/SERVER.md#the-tv-seat; the flag is the screen state's `copy` (D-47).
import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';

// The new TV's song element is detached (`new Audio()`), so record every element `play()` is called on, and every
// AudioContext made. shortcut: a copy of #3135's world/media.ts hook; use that once it is on main.
function trackAudio(): void {
	const played = new Set<HTMLMediaElement>();
	let contexts = 0;
	const play = HTMLMediaElement.prototype.play;
	HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
		played.add(this);
		return play.call(this);
	};
	const Ctx = window.AudioContext;
	window.AudioContext = class extends Ctx {
		constructor(...args: ConstructorParameters<typeof AudioContext>) {
			super(...args);
			contexts++;
		}
	};
	Object.defineProperty(window, '__encAudio', {
		value: () => ({
			playing: [...played].filter((m) => !m.paused && !m.muted && m.volume > 0 && m.currentTime > 0).length,
			contexts
		})
	});
}

const audioOf = (tv: Page) =>
	tv.evaluate(() => (window as unknown as { __encAudio: () => { playing: number; contexts: number } }).__encAudio());

async function openNextTv(ctx: BrowserContext): Promise<{ page: Page; reports: () => number }> {
	await ctx.addInitScript(soundOn);
	await ctx.addInitScript(trackAudio);
	const page = await ctx.newPage();
	let sent = 0;
	page.on('websocket', (ws) =>
		ws.on('framesent', (f) => {
			if (typeof f.payload === 'string' && f.payload.includes('"tv:telemetry"')) sent++;
		})
	);
	await page.goto('/tv?ui=next');
	return { page, reports: () => sent };
}

test('a second full-stage screen is a quiet copy: no sound, no audio graph, no playhead reports', async ({
	browser,
	world
}) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	const tvCtx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	const copyCtx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	// The room's TV is the screen with the room's TV cookie (the seat); the copy is a screen with a cookie of its own.
	await tvCtx.addCookies([world.tvCookie]);
	try {
		const theo = await world.openPhone('Theo');
		const tv = await openNextTv(tvCtx);
		await expect(tv.page.locator('[data-ui="enc-tv"]')).toBeVisible();
		const copy = await openNextTv(copyCtx);
		await expect(copy.page.locator('[data-ui="enc-tv"]')).toBeVisible();

		await readySong(world, theo, 'caroline');
		await queueReady(theo, 'caroline');
		await expect(tv.page.locator(STAGE)).toBeVisible({ timeout: 60_000 });
		await expect(copy.page.locator(STAGE)).toBeVisible();
		// The room's TV plays and reports its playhead.
		await expect.poll(async () => (await audioOf(tv.page)).playing, { timeout: 30_000 }).toBe(1);
		await expect.poll(() => tv.reports(), { timeout: 10_000 }).toBeGreaterThan(0);

		// 3 s mid-song: the copy stays quiet.
		const before = copy.reports();
		await copy.page.waitForTimeout(3_000);
		const heard = await audioOf(copy.page);
		console.log(`copy: ${heard.playing} playing, ${heard.contexts} contexts, ${copy.reports()} reports`);
		expect(heard.playing, 'the copy plays nothing').toBe(0);
		expect(heard.contexts, 'the copy makes no AudioContext').toBe(0);
		expect(copy.reports() - before, 'the copy sends no playhead').toBe(0);
		expect(copy.reports(), 'nor did it ever').toBe(0);

		// Mid-song another screen takes the seat ("Make this the TV", as a socket of the copy's own): the TV that lost
		// it goes quiet and stops reporting.
		await copy.page.evaluate(() => {
			const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws?role=tv`);
			ws.onopen = () => (ws.send(JSON.stringify({ t: 'hello' })), ws.send(JSON.stringify({ type: 'tv:claim' })));
			(window as unknown as { __claim: WebSocket }).__claim = ws;
		});
		await expect.poll(async () => (await audioOf(tv.page)).playing, { timeout: 10_000 }).toBe(0);
		const was = tv.reports();
		await tv.page.waitForTimeout(3_000);
		console.log(`demoted: ${(await audioOf(tv.page)).playing} playing, ${tv.reports() - was} reports in 3 s`);
		expect((await audioOf(tv.page)).playing, 'the demoted TV plays nothing').toBe(0);
		expect(tv.reports() - was, 'the demoted TV sends no playhead').toBe(0);
	} finally {
		await copyCtx.close();
		await tvCtx.close();
		await worker.stop();
	}
});
