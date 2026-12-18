// While Maya sings, her phone tunes her song from `/turn`'s Key and guide sheet (G-26). The server takes Theo's key
// (the `sound` control, open by default, #5674) and refuses it under the host's lock, and refuses the TV's and a
// cookieless socket's. Theo's phone, on Discover under the Now bar, has it only as the drawer song card's Key and
// guide row (H-05 §3), which shows the lock.
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { playbackOpFor, sendPlayerCommand, serverPlayback } from './audio-probe-support';

const OUT = process.env.P22_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });
const SINGING = '[data-turn-screen="singing"]';
const SHEET = '[data-region="sound-sheet"]';
/** Any key or guide control a phone could show: Singing's opener, the sheet's stepper, a guide choice. */
const TUNING = /^(Key and guide|Key up|Key down|More guide options)$/;

/** The singer's G-26 sheet, opened from Singing on `/turn` (her song takes her phone there). */
async function openSound(page: Page) {
	if (new URL(page.url()).pathname !== '/turn') await page.goto('/turn');
	await page.locator(SINGING).getByRole('button', { name: 'Key and guide' }).click({ timeout: 30_000 });
	const sheet = page.locator(SHEET);
	await expect(sheet).toBeVisible();
	return sheet;
}

/** A key or guide frame from a socket that carries no session cookie: what any device on the LAN can open. */
async function cookieless(baseURL: string, command: Record<string, unknown>): Promise<void> {
	const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=phone`);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error('the cookieless socket would not open'));
	});
	ws.send(JSON.stringify({ t: 'cmd', opId: crypto.randomUUID(), op: playbackOpFor(command) }));
	await new Promise((r) => setTimeout(r, 500));
	ws.close();
}

test('the playing song key is the room’s sound control: open, then locked by the host', async ({ world }) => {
	test.setTimeout(240_000);
	// A guide mix, so the song HAS a guide to change: a refused guide frame is then a real refusal, not a no-op.
	const worker = await startFakeWorker(world, { seconds: 60, guideMix: true });
	try {
		const tv = await world.openTv();
		const maya = await world.openPhone('Maya');
		await readySong(world, maya, 'caroline');
		await queueReady(maya, 'caroline');
		const theo = await world.openPhone('Theo');
		// Theo's OWN app socket, passed through, so a frame sent on it is what an old tab would send, and the server's
		// answer reaches Theo's app (and its toast) rather than a probe socket.
		let theoToServer: ((m: string) => void) | null = null;
		const theoHeard: string[] = [];
		await theo.routeWebSocket(/\/ws/, (ws) => {
			const server = ws.connectToServer();
			theoToServer = (m) => server.send(m);
			server.onMessage((m) => {
				if (String(m).includes('"t":"reject"')) theoHeard.push(String(m));
				ws.send(m);
			});
			ws.onMessage((m) => server.send(m));
		});
		await theo.goto('/');
		await expect(theo.locator(SEL.npStripTitle)).toContainText(/caroline/i, { timeout: 30_000 });
		const entryId = (await serverPlayback(world.baseURL)).state.currentEntryId as string;
		expect(entryId).toBeTruthy();
		let theoOps = 0;
		const fromTheo = (command: Record<string, unknown>) =>
			theoToServer!(JSON.stringify({ t: 'cmd', opId: `theo-${++theoOps}`, op: playbackOpFor(command) }));

		// The transport is still everyone's: Theo pauses Maya's song, which also keeps it from ending mid-probe.
		fromTheo({ cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);

		// Theo's phone: no key or guide control but the drawer song card's row. Maya's sheet has both, live.
		await expect(theo.getByRole('button', { name: TUNING })).toHaveCount(0);
		await theo.locator('[data-region="nowbar"] .open').click();
		await expect(theo.locator('[data-region="song-card"]')).toBeVisible();
		await expect(theo.getByRole('button', { name: TUNING })).toHaveCount(0);
		const row = theo.locator('[data-region="sound-row"]');
		await expect(row).toHaveAccessibleName(/^Key and guide, /);
		await expect(theo.locator(SHEET)).toHaveCount(0);
		const sheet = await openSound(maya);
		await expect(sheet.getByRole('button', { name: 'Key up' })).toBeEnabled();
		await expect(sheet.getByText('Full', { exact: true })).toBeEnabled();

		// Maya raises twice from her own phone: it lands.
		const raise = sheet.getByRole('button', { name: 'Key up' });
		await raise.click();
		await raise.click();
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.keyShift).toBe(2);

		// #5674: the key and guide are the room's `sound` control, open by default. Theo's row opens G-26 for Maya's
		// song (B3); his change lands, toasts him with Undo (B8), and Maya hears who did it (B6, B7).
		await row.click();
		const theoSheet = theo.locator(SHEET);
		await expect(theoSheet).toContainText("Maya's phone shows it was you.");
		await theoSheet.getByRole('button', { name: 'Key up' }).click();
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.keyShift).toBe(3);
		await expect(theo.locator('[data-sonner-toast]', { hasText: 'Key +3 for Maya' })).toBeVisible();
		await expect(maya.locator('[data-sonner-toast]', { hasText: 'Theo set your key to +3' })).toBeVisible();
		await expect(sheet.locator('[data-region="sound-key-by"]')).toHaveText('Theo changed this.');
		if (OUT)
			for (const [who, page] of [
				['fan', theo],
				['singer', maya]
			] as const)
				await page.screenshot({ path: `${OUT}/sheet-by-${who}-390.png` });
		// Under the host's `sound` lock it is refused, to Theo alone; the singer's own change still lands. Theo's open
		// sheet closes into C-24, and the row says Locked (B2).
		expect((await maya.request.post('/api/room/host')).status()).toBe(200);
		const lock = { data: { locks: ['sound'], all: false } };
		expect((await maya.request.put('/api/room/host/locks', lock)).ok()).toBe(true);
		await expect(theo.getByRole('dialog', { name: 'Key and guide is locked' })).toBeVisible({ timeout: 10_000 });
		await expect(theoSheet).toHaveCount(0);
		if (OUT) await theo.screenshot({ path: `${OUT}/locked-fan-390.png` });
		await theo.keyboard.press('Escape');
		await expect(row).toContainText('Locked');
		fromTheo({ cmd: 'key', semitones: 5, entryId });
		fromTheo({ cmd: 'guide', level: 0.9, entryId });
		await expect
			.poll(() => theoHeard.map((m) => JSON.parse(m)))
			.toEqual([
				{ t: 'reject', opId: 'theo-2', code: 'locked' },
				{ t: 'reject', opId: 'theo-3', code: 'locked' }
			]);
		// The TV's socket and a socket with no cookie: refused, as for the transport.
		await sendPlayerCommand(tv, { cmd: 'key', semitones: -4, entryId });
		await sendPlayerCommand(tv, { cmd: 'guide', level: 0.9, entryId });
		await cookieless(world.baseURL, { cmd: 'key', semitones: 7, entryId });
		await cookieless(world.baseURL, { cmd: 'guide', level: 0.9, entryId });
		await theo.waitForTimeout(1_000);
		const after = (await serverPlayback(world.baseURL)).state;
		// No 0.9 took: the song still plays at the room's default guide (`now.guideLevel` is the level it plays, #3672).
		expect({ keyShift: after.keyShift, guideLevel: after.guideLevel }).toEqual({ keyShift: 3, guideLevel: 0.35 });
		await expect(maya.locator('[data-sonner-toast]', { hasText: 'Only' })).toHaveCount(0);

		if (OUT) {
			// Shots of the fan's song card and the singer's sheet at rest, not of the notice over them.
			await expect(theo.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 10_000 });
			for (const [who, page] of [
				['fan', theo],
				['singer', maya]
			] as const) {
				for (const vp of [
					{ width: 390, height: 844 },
					{ width: 320, height: 568 }
				]) {
					await page.setViewportSize(vp);
					await page.waitForTimeout(400);
					await page.screenshot({ path: `${OUT}/phone-now-${who}-${vp.width}.png` });
				}
			}
			await tv.screenshot({ path: `${OUT}/tv-1920.png` });
		}
	} finally {
		await worker.stop();
	}
});

test('the singer’s first key tap moves nothing on a fan’s phone', async ({ world }) => {
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		await world.openTv();
		const maya = await world.openPhone('Maya');
		await readySong(world, maya, 'caroline');
		await queueReady(maya, 'caroline');
		const theo = await world.openPhone('Theo');
		await theo.goto('/');
		await expect(theo.locator(SEL.npStripTitle)).toContainText(/caroline/i, { timeout: 30_000 });
		await sendPlayerCommand(maya, { cmd: 'pause' });
		const sheet = await openSound(maya);
		await theo.evaluate(() => {
			const w = window as unknown as { __cls: number };
			w.__cls = 0;
			new PerformanceObserver((l) => {
				for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
					if (!e.hadRecentInput) w.__cls += e.value;
			}).observe({ type: 'layout-shift', buffered: false });
		});
		await sheet.getByRole('button', { name: 'Key up' }).click();
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.keyShift).toBe(1);
		await theo.waitForTimeout(800);
		expect(await theo.evaluate(() => (window as unknown as { __cls: number }).__cls), 'CLS on the fan’s phone').toBe(0);
	} finally {
		await worker.stop();
	}
});
