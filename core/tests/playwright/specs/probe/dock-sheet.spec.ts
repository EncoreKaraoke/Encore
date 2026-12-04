// THE DOCK AND ITS QUEUE SHEET (#1475, #1558): with the keyboard up the dock is a hairline; the dock is a mini-player
// card, and a tap on its now-line or a swipe up on it opens the Queue sheet (what is playing, the clock and the
// transport, then the Queue); a swipe down or Back closes it. A drag on the page opens nothing. Any phone's sheet
// seeks someone else's song (D-02 `playback`, open while no room host locked it).
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, openQueue, openSheet, queueReady, readySong } from '../../world/actors';
import { serverPlayback } from './audio-probe-support';
import type { Page } from '@playwright/test';

// Long enough that the first song is still on while the test reads it.
const SECS = 90;
test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }] });

const dockH = (p: Page) =>
	p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dock-h')));

/** A real touch drag, over CDP: Playwright's own touch API cannot hold a multi-step move. */
async function touchDrag(p: Page, x: number, y: number, dy: number, film?: (i: number) => Promise<void>) {
	const cdp = await p.context().newCDPSession(p);
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
	for (let i = 1; i <= 8; i++) {
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / 8 }] });
		await p.waitForTimeout(16);
	}
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await cdp.detach();
	if (film) for (let i = 0; i < 10; i++) await film(i);
}
const centre = async (p: Page, sel: string) => {
	const b = (await p.locator(sel).first().boundingBox())!;
	return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test('keyboard up: a hairline; the card opens the Queue sheet, a drag on the page opens nothing; host seeks', async ({
	world
}, testInfo) => {
	const worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		// The API sign-in skips /host, which is what forgets a phone's cached "not host": a reload asks afresh.
		await host.reload();
		await readySong(world, maya, 'caroline');
		await readySong(world, maya, 'believin');
		await world.openTv();
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');

		// Theo, a guest, on Sing with the keyboard closed.
		await theo.setViewportSize({ width: 390, height: 844 });
		await openBrowseFromHome(theo);
		await expect(theo.locator(SEL.npStrip)).toBeVisible();
		await expect(theo.locator(SEL.sheetKey)).toHaveAttribute('aria-expanded', 'false');
		const full = await dockH(theo);
		// The strip's one row (no tab bar under it since #1475), far taller than the keyboard's line.
		expect(full).toBeGreaterThan(40);
		await theo.locator(SEL.search).fill('ca');
		const top = async () => (await theo.locator(SEL.search).boundingBox())!.y;
		const before = await top();
		await theo.screenshot({ path: testInfo.outputPath('dock-keyboard-closed.png') });

		// The keyboard: the visual viewport loses 344 px, as a phone keyboard takes it.
		await theo.setViewportSize({ width: 390, height: 500 });
		await expect(theo.locator('.dock.kb')).toHaveCount(1);
		await expect(theo.locator(SEL.npStrip)).toBeHidden();
		await expect(theo.locator('.kb-line')).toBeVisible();
		expect(await dockH(theo)).toBeLessThanOrEqual(4);
		expect(await top(), 'the search box stays where it was').toBe(before);
		await theo.screenshot({ path: testInfo.outputPath('dock-keyboard-open.png') });
		await theo.setViewportSize({ width: 390, height: 844 });
		await expect(theo.locator(SEL.npStrip)).toBeVisible();
		expect(await dockH(theo)).toBe(full);
		await theo.locator(SEL.search).fill('');

		// A drag up on the page opens nothing: only the dock's card is the sheet's handle (#1558).
		await touchDrag(theo, 195, 400, -200);
		await theo.waitForTimeout(400);
		await expect(theo.locator(SEL.queueSheet), 'a drag on the page opens nothing').toHaveCount(0);
		await expect(theo.locator(SEL.sheetKey)).toHaveAttribute('aria-expanded', 'false');

		// A swipe up on the card's now-line opens it, filmed for the PR's GIF.
		const key = await centre(theo, SEL.sheetKey);
		await touchDrag(theo, key.x, key.y, -120, async (i) => {
			await theo.screenshot({ path: testInfo.outputPath(`sheet-open-${String(i).padStart(2, '0')}.png`) });
		});
		const sheet = theo.locator(SEL.queueSheet);
		await expect(sheet).toBeVisible();
		await expect(sheet.locator('.head')).toContainText('Maya');
		await expect(theo.locator(SEL.queueElapsed)).toBeVisible();
		await expect(sheet.locator('input[type=range]'), 'a guest seeks too (D-02)').toHaveCount(1);
		await expect(sheet.locator('.bar')).toHaveCount(0);
		await expect(sheet.getByRole('button', { name: 'Skip', exact: true })).toBeVisible();
		await expect(sheet.locator(SEL.queueMyCard), 'your turn is in the sheet').toBeVisible();
		expect(await dockH(theo), 'the sheet floats; the dock does not grow').toBe(full);
		await theo.screenshot({ path: testInfo.outputPath('dock-sheet-guest.png') });

		// A swipe down on the sheet's own handle closes it; the dock's key opens it; Back closes it.
		const grab = await centre(theo, `${SEL.queueSheet} .grab`);
		await touchDrag(theo, grab.x, grab.y, 160);
		await expect(sheet).toHaveCount(0);
		await openSheet(theo);
		await theo.goBack();
		await expect(sheet).toHaveCount(0);
		await expect(theo, 'Back closed the sheet, not the page').toHaveURL(/\/$/);

		// From the keyboard: Enter on the now-line puts focus in the sheet, and Esc gives it back to the now-line.
		await theo.locator(SEL.sheetKey).focus();
		await theo.keyboard.press('Enter');
		await expect(sheet).toBeVisible();
		const inSheet = () =>
			theo.evaluate(() => !!document.querySelector('#queue-sheet')?.contains(document.activeElement));
		await expect.poll(inSheet, { message: 'focus moved into the sheet' }).toBe(true);
		// Tab and Shift+Tab cycle inside the modal sheet, never onto the page under the scrim.
		for (const key of [...Array(24).fill('Tab'), ...Array(24).fill('Shift+Tab')]) {
			await theo.keyboard.press(key);
			expect(await inSheet(), `${key} took focus out of the sheet`).toBe(true);
		}
		await theo.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await expect(theo.locator(`${SEL.sheetKey}:focus`), 'focus is back on the now-line').toHaveCount(1);

		// The Queue tab has no Now block: the dock is the one place that says what is playing.
		await openQueue(theo);
		await expect(theo.locator('main .now')).toHaveCount(0);
		await expect(theo.locator(SEL.queueMyCard)).toBeVisible();
		await theo.screenshot({ path: testInfo.outputPath('queue-tab-390.png') });

		// 320: the dock at rest on Sing, and the sheet over it.
		await theo.setViewportSize({ width: 320, height: 568 });
		await openBrowseFromHome(theo);
		await theo.waitForTimeout(300);
		await theo.screenshot({ path: testInfo.outputPath('dock-closed-320.png') });
		// Under Reduce Motion the sheet does not rise and the scrim does not fade: it is simply there (UI-CHECKLIST).
		await theo.emulateMedia({ reducedMotion: 'reduce' });
		await openSheet(theo);
		const anim = await theo.evaluate(() =>
			['#queue-sheet', '.scrim'].map((s) => getComputedStyle(document.querySelector(s)!).animationName)
		);
		expect(anim, 'Reduce Motion: the sheet and its scrim run no animation').toEqual(['none', 'none']);
		await theo.waitForTimeout(300);
		await theo.screenshot({ path: testInfo.outputPath('dock-sheet-320.png') });
		await theo.goBack();

		// The host's sheet seeks.
		await openBrowseFromHome(host);
		await openSheet(host);
		const seek = host.locator(`${SEL.queueSheet} input[type=range]`);
		await expect(seek).toBeVisible();
		await host.screenshot({ path: testInfo.outputPath('dock-sheet-host.png') });
		await seek.evaluate((el: HTMLInputElement) => {
			el.value = '60';
			el.dispatchEvent(new Event('input', { bubbles: true }));
			el.dispatchEvent(new Event('change', { bubbles: true }));
		});
		await expect
			.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec, {
				message: 'the seek reached the room'
			})
			.toBeGreaterThanOrEqual(59);
	} finally {
		await worker.stop();
	}
});
