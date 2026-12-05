// #2714 (D-44, C-04 §7): a new room's lyrics are the sign face with one line each side of the current one, on the
// old /tv as on C-04's preview. A song with words plays on the room's TV; the current row draws in Encore Sign and the
// room reads D-44's defaults. TV_LYRICS_SHOTS=<dir> writes the PR's frame.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import { saveWords } from '../../world/lyrics';
import type { Page } from '@playwright/test';

test.use({
	demoLibrary: [[...DEMO_LIBRARY, { file: 'lyric-fix-song.wav', seconds: 40, hz: [220, 330] }], { scope: 'test' }]
});

const LINES = Array.from({ length: 40 }, (_, i) => ({ text: `Every light in the room is on you, line ${i + 1}` }));
const audit = async (page: Page, mediaId: string) =>
	(await (await page.request.get(`/api/audit/${mediaId}`)).json()).media;

test('#2714: a new room’s TV lyrics are the sign face with one line each side', async ({ world }) => {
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

	const tv = await world.openTv();
	await tv.emulateMedia({ reducedMotion: 'reduce' });
	await tv.locator(SEL.tvConnected).waitFor({ state: 'attached' });
	await tv.mouse.click(960, 540);
	await tv.locator(SEL.lyricsRowCurrent).waitFor({ timeout: 30_000 });
	// The faces are `font-display: optional` (fonts.css): a cold first load keeps the fallback, as a TV's very first
	// visit does. Once more, warm, as a TV that has opened /tv before.
	await tv.reload();
	await tv.mouse.click(960, 540);
	// A few lines in, so a line before the current one is on screen too.
	await expect(tv.locator(SEL.lyricsRowCurrent)).toContainText(/line ([4-9]|\d\d)\b/, { timeout: 30_000 });
	await tv.evaluate(async () => {
		await document.fonts.load('700 1em "Encore Sign"');
		await document.fonts.ready;
	});
	const dir = process.env.TV_LYRICS_SHOTS;
	if (dir) await tv.screenshot({ path: `${dir}/tv-lyrics-1920.png` });

	const settings = (await (await phone.request.get('/api/room/settings')).json()) as {
		data: { tvLyrics: { font: string; lines: string } };
	};
	expect(settings.data.tvLyrics).toMatchObject({ font: 'sign', lines: '1' });
	const face = await tv.locator(SEL.lyricsRowCurrent).evaluate((el) => getComputedStyle(el).fontFamily);
	expect(face).toContain('Encore Sign');
});
