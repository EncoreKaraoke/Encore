// #2558 (D-44 `tvLyrics` on the new TV), previewed, in a real room: the lyric look a phone saves is the one the stage
// draws (size, face, case, lines around the sung one, the word wipe or the whole line), and a change mid-song lands.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';

const STAGE = 'main.scene[data-screen="T-04"]';
const LY = `${STAGE} .ly:not(.instrumental)`;

async function save(phone: Page, tvLyrics: Record<string, unknown>) {
	const res = await phone.request.put('/api/room/settings', { data: { patch: { tvLyrics } } });
	expect(res.status(), `PUT /api/room/settings ${JSON.stringify(tvLyrics)}`).toBe(200);
}

// Polled: the sung row is replaced at each line change, and one read between resolve and evaluate gets a removed
// row's empty style (#6106).
const look = (tv: Page) =>
	tv.locator(`${LY}[data-role="cur"]`).evaluate((el) => {
		const s = getComputedStyle(el);
		const body = getComputedStyle(document.documentElement).getPropertyValue('--enc-font-family-body').trim();
		return {
			// px to one place: the rem-based size lands a hair off (59.9999).
			size: Math.round(parseFloat(s.fontSize) * 10) / 10,
			plain: s.fontFamily.split(',')[0]!.trim() === body.split(',')[0]!.trim(),
			caps: s.textTransform,
			live: el.querySelector('.row[data-live]') !== null
		};
	});

test.describe(() => {
	test.setTimeout(180_000);

	test('the saved look is the stage: Huge, Plain, Caps, the sung line alone, lit whole', async ({ browser, world }) => {
		const worker = await startFakeWorker(world, { seconds: 60 });
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
		try {
			const theo = await world.openPhone('Theo');
			await ctx.addInitScript(soundOn);
			const tv = await ctx.newPage();
			await tv.goto('/tv?ui=next');
			await save(theo, { size: 'huge', font: 'plain', caps: 'caps', lines: '0', style: 'line' });
			await readySong(world, theo, 'caroline');
			await queueReady(theo, 'caroline');
			await expect(tv.locator(`${LY}[data-role="cur"]`)).toBeVisible({ timeout: 60_000 });
			// Bigger is 48 px at 960, so Huge is 125 % of it.
			await expect.poll(() => look(tv)).toEqual({ size: 60, plain: true, caps: 'uppercase', live: false });
			await expect(tv.locator(LY)).toHaveCount(1);
		} finally {
			await ctx.close();
			await worker.stop();
		}
	});

	test('mid-song, a new size lands on the stage (from the next line)', async ({ browser, world }) => {
		const worker = await startFakeWorker(world, { seconds: 60 });
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
		try {
			const theo = await world.openPhone('Theo');
			await ctx.addInitScript(soundOn);
			const tv = await ctx.newPage();
			await tv.goto('/tv?ui=next');
			await readySong(world, theo, 'caroline');
			await queueReady(theo, 'caroline');
			await expect(tv.locator(`${LY}[data-role="cur"]`)).toBeVisible({ timeout: 60_000 });
			// The defaults: Bigger, Sign, as written, one line each side, the word wipe.
			await expect.poll(() => look(tv)).toEqual({ size: 48, plain: false, caps: 'none', live: true });
			await save(theo, { size: 'big' });
			await expect.poll(async () => (await look(tv)).size).toBe(38.4);
		} finally {
			await ctx.close();
			await worker.stop();
		}
	});
});
