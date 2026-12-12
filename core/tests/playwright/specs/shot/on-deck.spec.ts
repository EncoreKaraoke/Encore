// ON DECK, driven for real: three singers, a fake worker so the songs are ready, Theo singing, Maya next, Ana
// behind her. Maya sets −2 on her waiting turn before it comes up (`turn.prefs`, as the old On deck card's key sent
// it: that card went with `/queue`); Theo skips; her song starts in −2 and the new TV's stage names her. Frames go to
// ON_DECK_OUT (or the test's output dir): her phone on `/turn`, the TV at 1920x1080 in both schemes.
// Not yet is G-21's Let others go first (probe/my-pick-more.spec.ts).
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openLine, queueReady, readySong, transportTap } from '../../world/actors';
import { serverPlayback } from '../probe/audio-probe-support';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ROWS = '[data-region="line"] [data-line-row]';

/** D-05's `turn.prefs` for this phone's row titled `song`, on a new socket from the page (its own session cookie).
 *  Resolves once the server answered it. */
async function setKey(page: Page, song: string, keyShift: number): Promise<void> {
	const id = await page.locator(ROWS, { hasText: song }).getAttribute('data-line-row');
	expect(id, `no line row for ${song}`).toBeTruthy();
	const answer = await page.evaluate(
		({ id, keyShift }) =>
			new Promise<string>((resolve, reject) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
				ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
				ws.onmessage = (m) => {
					const f = JSON.parse(String(m.data));
					if (f.t === 'snapshot') {
						const op = { op: 'turn.prefs', turnId: id, keyShift, guideLevel: null };
						ws.send(JSON.stringify({ t: 'cmd', opId: crypto.randomUUID(), op }));
					}
					if (f.t === 'ack' || f.t === 'reject') {
						ws.close();
						resolve(f.t);
					}
				};
				ws.onerror = () => reject(new Error('turn.prefs socket failed'));
			}),
		{ id: id!, keyShift }
	);
	expect(answer, 'the server refused the key').toBe('ack');
}

test('on deck: the preset key, and the singer on the TV', async ({ world }, testInfo) => {
	const out = process.env.ON_DECK_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	const worker = await startFakeWorker(world);
	try {
		const theo = await world.openPhone('Theo');
		const maya = await world.openPhone('Maya', { stop: 'End' });
		const ana = await world.openPhone('Ana');
		await readySong(world, theo, 'believin');
		await readySong(world, theo, 'caroline');
		await readySong(world, theo, 'prayer');

		await queueReady(theo, 'believin');
		await queueReady(maya, 'caroline');
		await queueReady(ana, 'prayer');

		await openLine(maya);
		await setKey(maya, 'sweet-caroline', -2);

		// Theo's turn ends; Maya's starts in the key she set, and her phone goes to `/turn` (G-24, since the switch #2007).
		await transportTap(theo, 'skip');
		await expect(maya.locator('[data-turn-screen="up"], [data-turn-screen="singing"]')).toBeVisible();
		await expect(maya.locator(SEL.npStripTitle)).toContainText(/caroline/i);
		await maya.screenshot({ path: join(out, 'phone-singing-after-preset.png') });

		// The song plays in the key she set.
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.keyShift).toBe(-2);

		// The new TV's stage names Maya and her song. Dropped: the old lower third's "Key -2" (#992's words). T-04 shows no
		// key at all; the preset moves the audio only (TV-34).
		const tv = await world.openTv();
		const stage = tv.locator('[data-screen="T-04"] .t04');
		await expect(stage.locator('header.band .chip .name')).toHaveText('Maya', { timeout: 30_000 });
		await expect(stage.locator('header.band .song')).toContainText(/caroline/i);
		await expect(stage).not.toContainText('Key');
		for (const scheme of ['dark', 'light'] as const) {
			await tv.emulateMedia({ colorScheme: scheme });
			await tv.screenshot({ path: join(out, `tv-stage-${scheme}.png`) });
		}
	} finally {
		await worker.stop();
	}
});

// Mid-song, the singer goes from Singing to Search and queues her next song (#2966), and Search stays put; the line
// then holds that one song of hers.
test('while you are the one singing, an Add from Search leaves you on Search, and the line has the song', async ({
	world
}) => {
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const maya = await world.openPhone('Maya', { stop: 'End' });
		await readySong(world, maya, 'caroline');
		await readySong(world, maya, 'prayer');
		await queueReady(maya, 'caroline');
		const singing = maya.locator('[data-turn-screen="singing"]');
		await expect(singing).toBeVisible({ timeout: 15_000 });
		await expect(maya.locator(SEL.npStripTitle)).toContainText(/caroline/i);
		// #5495: the singing sheet's ✕ goes back to Discover, its field to Search.
		await singing.locator('[data-region="turn-close"]').click();
		await maya.locator(SEL.searchDoor).first().click();
		await expect(maya).toHaveURL(/\/search$/);
		await queueReady(maya, 'prayer');
		await maya.waitForTimeout(1_000);
		await expect(maya, 'the Add mid-song leaves the singer on Search').toHaveURL(/\/search/);
		await openLine(maya);
		await expect(maya.locator(ROWS)).toHaveCount(1);
		await expect(maya.locator(ROWS)).toContainText('livin-on-a-prayer');
	} finally {
		await worker.stop();
	}
});
