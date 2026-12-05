// The sign face on a cold /tv (as #2701 on the phone). The room's lyrics font is Sign (D-44) and the faces are `optional`
// (fonts.css): a face first asked for after the first paint is never used unless its file is already in hand, and
// the words only show once a song plays. So /tv preloads that one file, and the words draw in it. Read off the
// painted glyphs (CDP), on the TV's own fresh context.
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import type { Page } from '@playwright/test';

const SIGN = 'Asap Condensed';

/** The families Chromium drew a node's glyphs with. */
async function painted(page: Page, selector: string): Promise<string[]> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('DOM.enable');
	await cdp.send('CSS.enable');
	const { root } = await cdp.send('DOM.getDocument');
	const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
	const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
	return fonts.map((f) => f.familyName);
}

/** A demo track processed until it has lyrics, so the TV has words to draw. */
async function readyWithLyrics(world: World, page: Page, query: string): Promise<void> {
	const track = await world.awaitDemoTrack(query);
	const res = await page.request.post('/api/process', { data: { mediaId: track.id } });
	if (!res.ok()) throw new Error(`/api/process refused "${query}": ${res.status()}`);
	await expect
		.poll(
			async () => {
				const body = (await (await page.request.get(`/api/search?q=${encodeURIComponent(query)}`)).json()) as {
					ready: { id: string; lyricsRef?: string | null }[];
				};
				return body.ready.some((r) => r.id === track.id && !!r.lyricsRef);
			},
			{ timeout: 60_000, message: `"${query}" never reached ready with lyrics` }
		)
		.toBe(true);
}

test("a cold /tv draws a Sign room's words in the sign face", async ({ world }) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world);
	try {
		const phone = await world.openPhone('Sam');
		await world.becomeHost(phone);
		await readyWithLyrics(world, phone, 'caroline');
		const put = await phone.request.put('/api/room/settings', { data: { patch: { lyricsFont: 'sign' } } });
		expect(put.ok(), `PUT lyricsFont=sign -> ${put.status()}`).toBe(true);
		await queueReady(phone, 'caroline');

		const tv = await world.openTv();
		await tv.locator(SEL.tvConnected).waitFor({ state: 'attached' });
		// One real tap, so the document may play sound, as a room's TV is.
		await tv.mouse.click(960, 540);
		await expect(tv.locator(SEL.lyricsRowCurrent)).toBeAttached({ timeout: 25_000 });
		await tv.evaluate(() => document.fonts.ready);
		expect(await painted(tv, SEL.lyricsRowCurrent)).toContain(SIGN);
	} finally {
		await worker.stop();
	}
});
