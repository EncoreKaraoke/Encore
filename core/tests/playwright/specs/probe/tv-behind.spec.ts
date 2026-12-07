// #2558 (D-44 `tvBehind` on the new TV), previewed, in a real room: a phone saves Behind the lyrics and the new TV
// redraws at once. Song colours lays the song's palette over the night's colour; One colour is the night's alone;
// Visualizer is T-04's band, still unless the box's `beat-visualizer` extra is on (D-48).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';
/** The backdrop's own image, the glow atlas alone: no song wash over it. */
const ROOM_GLOW = /^url\("[^"]*\/tv\/glow\/atlas\.webp"\)$/;

async function save(phone: Page, tvBehind: string) {
	const res = await phone.request.put('/api/room/settings', { data: { patch: { tvBehind } } });
	expect(res.status(), `PUT /api/room/settings ${tvBehind}`).toBe(200);
}

const backdrop = (tv: Page) =>
	tv.locator('[data-tv-root] > .backdrop').evaluate((el) => getComputedStyle(el).backgroundImage);

test('each Behind the lyrics choice saved from a phone redraws the stage at once', async ({ browser, world }) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	try {
		const theo = await world.openPhone('Theo');
		// The beat-visualizer switch off by name, whatever the catalogue's default (a graduated extra is on, TV-67).
		await world.becomeHost(theo);
		const off = await theo.request.put('/api/admin/tv-extras/beat-visualizer', { data: { enabled: false } });
		expect(off.status()).toBe(200);
		const track = await world.awaitDemoTrack('caroline');
		// The song's record, beside it as the worker writes it: a level each 500 ms and its three colours.
		const dir = join(world.mediaDir, 'derived', 'visual');
		mkdirSync(dir, { recursive: true });
		const energy = Array.from({ length: 40 }, (_, i) => (i * 37) % 256);
		const onsetsMs = Array.from({ length: 16 }, (_, i) => i * 500);
		writeFileSync(
			join(dir, `${track.id}.json`),
			JSON.stringify({ binMs: 500, energy, onsetsMs, palette: ['#ff3366', '#22ccee', '#ffaa00'] })
		);
		await ctx.addInitScript(soundOn);
		const tv = await ctx.newPage();
		await tv.goto('/tv?ui=next');
		await readySong(world, theo, 'caroline');
		await queueReady(theo, 'caroline');
		await expect(tv.locator(STAGE)).toBeVisible({ timeout: 60_000 });
		// Paused, so the 8 s song holds the stage up while the choices change.
		await sendPlayerCommand(theo, { cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);

		// Song colours, the default: the song's palette over the night's colour; no band.
		await expect.poll(() => backdrop(tv), { timeout: 15_000 }).toContain('gradient');
		await expect(tv.locator(`${STAGE} [data-viz]`)).toHaveCount(0);

		// One colour: the backdrop as it is, the phase colour under the glow atlas's room cell (#3349), no wash.
		await save(theo, 'one');
		await expect.poll(() => backdrop(tv)).toMatch(ROOM_GLOW);

		// Visualizer with the extra off: the still band, no canvas.
		await save(theo, 'viz');
		await expect(tv.locator(`${STAGE} [data-viz="still"]`)).toBeVisible();
		await expect(tv.locator(`${STAGE} canvas`)).toHaveCount(0);
		expect(await backdrop(tv)).toMatch(ROOM_GLOW);
		// The live band (the extra on) is tests/playwright/specs/probe/tv-extras.spec.ts.
	} finally {
		await ctx.close();
		await worker.stop();
	}
});
