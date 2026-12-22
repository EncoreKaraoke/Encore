// #2714 (D-44, C-04 §7): a new room's lyrics are the sign face with one line behind and two ahead of the current one,
// on the new TV's T-04. A song with words plays on the room's TV; the current line draws in Encore Sign and the room
// reads D-44's defaults. TV_LYRICS_SHOTS=<dir> writes the PR's frame.
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import { saveWords } from '../../world/lyrics';
import type { Page } from '@playwright/test';

test.use({
	demoLibrary: [[...DEMO_LIBRARY, { file: 'lyric-fix-song.wav', seconds: 40, hz: [220, 330] }], { scope: 'test' }]
});

const ROOT = 'main.scene';
const LINE = `${ROOT}[data-screen="T-04"] p.ly`;
const CURRENT = `${LINE}[data-role="cur"]`;
// Short enough for one row each: T-04 splits a long line in two (TV-08), and then its fit drops the far line.
const LINES = Array.from({ length: 40 }, (_, i) => ({ text: `All on you, line ${i + 1}` }));
const audit = async (page: Page, mediaId: string) =>
	(await (await page.request.get(`/api/audit/${mediaId}`)).json()).media;

test('#2714: a new room’s TV lyrics are the sign face, one line behind and two ahead, on a cold first load', async ({
	world,
	browser
}) => {
	await startFakeWorker(world, { seconds: 40 });
	const phone = await world.openPhone('Sam');
	await world.becomeHost(phone);
	const track = await world.awaitDemoTrack('lyric-fix');
	expect((await phone.request.post('/api/process', { data: { mediaId: track.id } })).ok()).toBe(true);
	await expect.poll(async () => (await audit(phone, track.id))?.lyricsRef ?? null, { timeout: 60_000 }).not.toBeNull();
	const auto = (await audit(phone, track.id)).lyricsRef;
	const pasted = await saveWords(phone.request, track.id, LINES, (await audit(phone, track.id)).lyricsEditRev ?? 0);
	expect(pasted.status(), await pasted.text()).toBe(200);
	await expect.poll(async () => (await audit(phone, track.id)).lyricsRef, { timeout: 30_000 }).not.toBe(auto);
	await queueReady(phone, track.title);

	// The room's TV on a fresh context: a cold first load, with nothing cached. The sign face is `optional`, used only
	// if it's already loaded when the words first ask for it, so record when the first lyric line appears, to compare
	// with when the face's file arrived.
	const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
	await ctx.addCookies([world.tvCookie]);
	const tv = await ctx.newPage();
	await tv.emulateMedia({ reducedMotion: 'reduce' });
	await tv.addInitScript((sel) => {
		const w = window as unknown as { firstLyricAt?: number };
		new MutationObserver((_, obs) => {
			if (!document.querySelector(sel)) return;
			w.firstLyricAt = performance.now();
			obs.disconnect();
		}).observe(document, { subtree: true, childList: true, attributes: true });
	}, CURRENT);
	await tv.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
	await expect(tv.locator(ROOT)).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	// T-07's press, if this browser kept the sound blocked: a click anywhere.
	await tv.mouse.click(960, 540);
	// A few lines in, so a line before the current one is on screen too.
	await expect(tv.locator(CURRENT)).toContainText(/line ([4-9]|\d\d)\b/, { timeout: 30_000 });
	const { faceAt, lyricAt } = await tv.evaluate(() => {
		const face = performance
			.getEntriesByType('resource')
			.find((e) => e.name.endsWith('/fonts/asap-condensed-700.woff2')) as PerformanceResourceTiming | undefined;
		return { faceAt: face?.responseEnd, lyricAt: (window as unknown as { firstLyricAt?: number }).firstLyricAt };
	});
	expect(faceAt, 'the sign face was fetched').toBeDefined();
	expect(lyricAt, 'a lyric line appeared').toBeDefined();
	const dir = process.env.TV_LYRICS_SHOTS;
	if (dir) await tv.screenshot({ path: `${dir}/tv-lyrics-1920.png` });
	// The face had arrived before the first words asked for it, so this cold load draws it (#2714).
	expect(faceAt!).toBeLessThan(lyricAt!);

	const settings = (await (await phone.request.get('/api/room/settings')).json()) as {
		data: { tvLyrics: { font: string; lines: string } };
	};
	expect(settings.data.tvLyrics).toMatchObject({ font: 'sign', lines: '2' });
	const face = await tv.locator(CURRENT).evaluate((el) => getComputedStyle(el).fontFamily);
	expect(face).toContain('Encore Sign');
	// On screen: the current line, one behind and two ahead (T-04's owner decision, #2558), none hidden by the fit pass.
	await expect(tv.locator(`${LINE}:not([data-fit="hidden"])`)).toHaveCount(4);
	// Polled, as the count is: the lines move on while the song plays, and one read can land mid-change (#6021).
	const roles = () => tv.locator(LINE).evaluateAll((ls) => ls.map((l) => l.getAttribute('data-role')));
	await expect.poll(roles).toEqual(['prev', 'cur', 'next', 'far']);
	await ctx.close();
});
