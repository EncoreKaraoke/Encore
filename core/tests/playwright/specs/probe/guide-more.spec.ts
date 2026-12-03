// The guide's More panel (#1464), in a real room: a TV and two phones, songs with a guide mix. On Maya's On deck card the
// panel sets a fine preset that the server keeps and the nearest of Off / Low / Full shows checked. When her song
// starts, the You're up flood's panel sets the live level, the TV keeps its place, and Room default hands it back.
// `GUIDE_MORE_OUT=<dir>` writes the frames.
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { HELLO, legacyEvents } from '../../world/frames';
import { openQueue, queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';
import type { QueueEntry } from '$lib/contract';

const OUT = process.env.GUIDE_MORE_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

/** The server's queue, from a probe socket's hello. */
async function serverQueue(baseURL: string): Promise<QueueEntry[]> {
	return new Promise((resolve, reject) => {
		const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=probe`);
		const timer = setTimeout(() => reject(new Error('no queue:sync within 5 s')), 5_000);
		ws.onopen = () => ws.send(HELLO);
		ws.onmessage = (ev: MessageEvent) => {
			for (const e of legacyEvents(ev.data) as { type: string; entries?: QueueEntry[] }[]) {
				if (e.type !== 'queue:sync') continue;
				clearTimeout(timer);
				ws.close();
				resolve(e.entries ?? []);
				return;
			}
		};
		ws.onerror = () => reject(new Error(`websocket error against ${baseURL}`));
	});
}

async function shoot(page: Page, name: string): Promise<void> {
	if (!OUT) return;
	for (const vp of [
		{ width: 390, height: 844 },
		{ width: 320, height: 568 }
	]) {
		await page.setViewportSize(vp);
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${OUT}/${name}-${vp.width}.png` });
	}
	await page.setViewportSize({ width: 390, height: 844 });
}

/** One frame of the GIF (open, then a drag): `gif-<n>.png`, numbered in order. */
let gifFrame = 0;
async function frame(page: Page): Promise<void> {
	if (!OUT) return;
	await page.waitForTimeout(120);
	await page.screenshot({ path: `${OUT}/gif-${String(gifFrame++).padStart(2, '0')}.png` });
}

test('More sets a fine guide level on the card and in the flood, and Room default gives it back', async ({ world }) => {
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world, { seconds: 60, guideMix: true });
	try {
		const theo = await world.openPhone('Theo');
		const maya = await world.openPhone('Maya');
		for (const q of ['caroline', 'believin']) await readySong(world, theo, q);
		await world.openTv();
		await queueReady(theo, 'caroline');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).toBeTruthy();
		await sendPlayerCommand(theo, { cmd: 'pause' });
		await queueReady(maya, 'believin');
		await openQueue(maya);

		// ON DECK: the preset.
		const card = maya.locator(SEL.queueMyCard);
		await expect(card).toBeVisible({ timeout: 15_000 });
		const more = card.getByRole('button', { name: 'More guide options' });
		await expect(more).toHaveAttribute('aria-expanded', 'false');
		await frame(maya);
		await more.click();
		await expect(more).toHaveAttribute('aria-expanded', 'true');
		const slider = card.getByRole('slider', { name: 'Guide' });
		await expect(slider).toBeFocused();
		await frame(maya);
		// The GIF's drag: a real pointer across the track, one frame per step.
		if (OUT) {
			const box = (await slider.boundingBox())!;
			const y = box.y + box.height / 2;
			await maya.mouse.move(box.x + box.width * 0.3, y);
			await maya.mouse.down();
			for (const at of [0.35, 0.45, 0.55, 0.65, 0.75, 0.6, 0.5]) {
				await maya.mouse.move(box.x + box.width * at, y, { steps: 3 });
				await frame(maya);
			}
			await maya.mouse.up();
		}
		await slider.fill('45');
		await expect(slider).toHaveAttribute('aria-valuetext', 'Guide 45%');
		const mine = async () => (await serverQueue(world.baseURL)).find((e) => e.status === 'queued');
		await expect.poll(async () => (await mine())?.guideLevel).toBe(0.45);
		await expect(card.getByRole('radio', { name: 'Low' })).toHaveAttribute('aria-checked', 'true');
		await shoot(maya, 'card-open');
		// A drag the browser cancels (pointercancel, touchcancel) ends the drag, so the room's next level shows again.
		// The pick is by keyboard: a tap on the segments is outside the panel and would close it.
		for (const cancel of ['pointercancel', 'touchcancel']) {
			await slider.evaluate((el: HTMLInputElement, type) => {
				el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
				el.value = '60';
				el.dispatchEvent(new Event('input', { bubbles: true }));
				el.dispatchEvent(new Event(type, { bubbles: true }));
			}, cancel);
			await expect.poll(async () => (await mine())?.guideLevel).toBe(0.6);
			await card.getByRole('radio', { name: 'Full' }).focus();
			await maya.keyboard.press('ArrowLeft');
			await expect.poll(async () => (await mine())?.guideLevel).toBe(0.3);
			await expect(slider).toHaveAttribute('aria-valuetext', 'Guide 30%');
		}
		await slider.fill('45');
		await expect.poll(async () => (await mine())?.guideLevel).toBe(0.45);
		// Escape closes it and hands focus back to the More key; the three choices are as they were.
		await maya.keyboard.press('Escape');
		await expect(slider).toHaveCount(0);
		await expect(more).toBeFocused();
		await expect(more).toHaveAttribute('aria-expanded', 'false');

		// UP: the live level, through the flood.
		await maya.goto('/');
		// The flood fires on a song START this page sees, so the page must hold Theo's song before the skip.
		await expect(maya.locator(SEL.npStripTitle).first()).toContainText('caroline', { timeout: 15_000 });
		const playing = (await serverPlayback(world.baseURL)).state.currentEntryId!;
		// Playing again first: the flood waits for a song that is playing, and a skip from a pause can start it held.
		await sendPlayerCommand(theo, { cmd: 'play' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(true);
		await sendPlayerCommand(theo, { cmd: 'skip', entryId: playing });
		const flood = maya.getByTestId('youre-up-flood');
		await expect(flood).toBeVisible({ timeout: 15_000 });
		await flood.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
		// While the song PLAYS, so a rewind would show: the position only ever moves on.
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec).toBeGreaterThan(0);
		const before = (await serverPlayback(world.baseURL)).state;
		// The preset rode into the song.
		expect(before.guideLevel).toBe(0.45);

		const floodMore = flood.getByRole('button', { name: 'More guide options' });
		await floodMore.click();
		const floodSlider = flood.getByRole('slider', { name: 'Guide' });
		await floodSlider.fill('80');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.guideLevel).toBe(0.8);
		await expect(flood.getByRole('radio', { name: 'Full' })).toHaveAttribute('aria-checked', 'true');
		// The TV keeps its place: a level change never rewinds the song.
		const after = (await serverPlayback(world.baseURL)).state;
		expect(after.isPlaying).toBe(true);
		expect(after.positionSec).toBeGreaterThanOrEqual(before.positionSec);
		expect(after.currentEntryId).toBe(before.currentEntryId);
		// Paused from here on, so the 60 s song can't end mid-check.
		await sendPlayerCommand(theo, { cmd: 'pause' });
		// A tap beside the slider keeps the flood up.
		const panel = flood.locator('[data-guide-more]');
		const pb = (await panel.boundingBox())!;
		await panel.click({ position: { x: pb.width - 4, y: pb.height - 4 } });
		await expect(flood).toBeVisible();
		await shoot(maya, 'flood-open');

		// Room default: the song has no level of its own again.
		await flood.getByRole('button', { name: 'Room default' }).click();
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.guideLevel).toBeNull();
	} finally {
		await worker.stop();
	}
});
