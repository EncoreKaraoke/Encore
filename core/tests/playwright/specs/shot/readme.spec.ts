// THE README FRAMES. One room driven end to end, so the screenshots in README.md show the app as it ships:
// a phone joining, a TV lobby with its QR, a queue with somebody on deck, and the TV after it hands over a turn.
// Run `README_SHOTS_OUT=../docs/screenshots bun run pw:shot readme.spec.ts` to refresh them, inside
// `mcr.microsoft.com/playwright:v1.56.1-noble` (docs/E2E.md): the app's system font stack changes every frame elsewhere.
// Then shrink the two TV frames to a 256-colour palette, which keeps the QR and text crisp:
// `for f in tv-lobby tv-up-next; do convert $f.png -strip -dither FloydSteinberg -colors 256 PNG8:$f.png; done`
//
// EVERY VALUE ON SCREEN IS A FIXTURE: the room code is minted per run, the join address is the same LAN-shaped
// one `frames.spec.ts` uses, the singers are the names the other shot specs use, and the songs are TheFatRat's
// (see CREDITS.md). The tracks are 8-second tones with a fake worker behind them, so no real stems are needed.
import { test, expect, pickColour } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openLine, queueReady, readySong, transportTap } from '../../world/actors';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const LINE = '[data-region="line"]';

const SONGS = ['Fly Away', 'Mayday', 'The Chosen'];

test.use({
	coreEnv: { ENCORE_PREVIEW_UI: '1' },
	demoLibrary: [
		SONGS.map((title, i) => ({ file: `TheFatRat - ${title}.wav`, seconds: 8, hz: [220 + i * 40, 330 + i * 40] })),
		{ scope: 'test' }
	]
});

test('readme: phone and TV frames', async ({ browser, world }, testInfo) => {
	const out = process.env.README_SHOTS_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });

	async function shoot(page: Page, name: string): Promise<void> {
		await page.evaluate(() => document.fonts.ready.then(() => true));
		await page.screenshot({ path: join(out, `${name}.png`), animations: 'disabled', caret: 'hide' });
	}

	/** A phone frame at 390 and again at 320, the narrowest phone the layout supports. */
	async function shootPhone(page: Page, name: string, ready: string): Promise<void> {
		for (const width of [390, 320]) {
			await page.setViewportSize({ width, height: 844 });
			await expect(page.locator(ready).first()).toBeInViewport();
			await shoot(page, `${name}-${width}`);
		}
	}

	const worker = await startFakeWorker(world);
	try {
		const tv = await world.openTv();
		const theo = await world.openPhone('Theo');
		await world.becomeHost(theo);
		// The join address is a machine setting; with it set, the TV paints a QR instead of the operator notice.
		// Written through A-14's route (D-46): its radios offer only this box's own addresses, and the shot wants a LAN one.
		const put = await theo.request.put('/api/admin/network', { data: { joinOrigin: 'http://192.168.7.42:3000' } });
		expect(put.ok()).toBe(true);
		const ana = await world.openPhone('Ana');

		// The join pane a scanned QR lands on, filled in: Maya joining the room Theo and Ana are already in.
		const anon = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
		const joinPage = await anon.newPage();
		await joinPage.emulateMedia({ reducedMotion: 'reduce' });
		// G-01 at the QR's `/join/CODE` (D-33; ENC-JOIN-090).
		await joinPage.goto(`/join/${encodeURIComponent(world.code)}`);
		await joinPage.locator(SEL.nameInput).fill('Maya');
		await pickColour(joinPage, 'End');
		await expect(joinPage.getByRole('button', { name: SEL.submit })).toBeEnabled();
		await shootPhone(joinPage, 'phone-join', SEL.nameInput);
		await anon.close();

		const maya = await world.openPhone('Maya', { stop: 'End' });
		await expect(tv.locator(SEL.tvLobby)).toBeVisible();
		await expect(tv.locator(SEL.tvQr).first()).toBeVisible();
		await expect(tv.locator(SEL.tvWhosHere)).toContainText("Who's here - 3");
		await shoot(tv, 'tv-lobby');

		for (const song of SONGS) await readySong(world, theo, song);
		await theo.goto('/');
		// Lower case: queueReady matches its query against the search cards case-blind.
		await queueReady(theo, 'fly away');
		await expect(theo.locator(SEL.npStripTitle)).toBeAttached();
		await queueReady(maya, 'mayday');
		await queueReady(ana, 'the chosen');

		// Maya's line (H-02 at /line, where /queue went): Theo singing, Maya on deck, Ana behind her. Still written as
		// `phone-queue`, the name README.md shows.
		await maya.emulateMedia({ reducedMotion: 'reduce' });
		await openLine(maya);
		await expect(maya.locator(`${LINE} [data-line-row]`)).toHaveCount(2);
		await shootPhone(maya, 'phone-queue', LINE);

		// Theo's turn ends; the TV hands the stage to Maya: T-03's intro, her name on the sign, until she starts.
		await transportTap(theo, 'skip');
		await expect(tv.locator(SEL.tvIntroSign)).toContainText('Maya', { timeout: 30_000 });
		// The sign's entrance, settled.
		await tv.waitForTimeout(800);
		await shoot(tv, 'tv-up-next');
	} finally {
		await worker.stop();
	}
});
