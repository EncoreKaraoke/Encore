// A /tv that reloads mid-song, mid-queue, as the Android TV shell does on every start (#1773, #1774). The reload
// keeps the page's storage but can come back under a NEW `encore_tv` cookie while core still holds the old page's
// socket. It must come back as the TV at once, and play its own song's guide mix, then the next song's.
import { test, expect } from '../../world/fixtures';
import { WebSocket } from 'ws';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import { readMaster, serverPlayback, singTrack, tapStage, TRACKS, type ReadyMedia } from './audio-probe-support';
import type { Page } from '@playwright/test';

const playing = (tv: Page) =>
	tv.evaluate(() => {
		const m = [...document.querySelectorAll<HTMLMediaElement>('audio')].find((e) => !e.paused);
		return m ? { muted: m.muted, src: m.getAttribute('src') ?? '' } : null;
	});

async function awaitMix(tv: Page, media: ReadyMedia, what: string): Promise<void> {
	await expect
		.poll(async () => (await readMaster(tv))?.src ?? '', { timeout: 20_000, message: `${what}: its own guide mix` })
		.toContain(media.guideMixRef!);
}

for (const cookie of ['kept', 'lost'] as const) {
	test(`a /tv reloaded mid-song with its cookie ${cookie} is the TV again, with each song's own guide`, async ({
		world
	}) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world, { guideMix: true, seconds: 30 });
		const stale: WebSocket[] = [];
		try {
			const tv = await world.openTv();
			await tv.locator(SEL.tvRoot).first().waitFor({ state: 'attached', timeout: 30_000 });
			await tapStage(tv);
			const phone = await world.openPhone('Ana');
			await openBrowseFromHome(phone);
			const first = await singTrack(phone, world.baseURL, TRACKS.caroline);
			const next = await singTrack(phone, world.baseURL, TRACKS.believin);
			await awaitMix(tv, first, 'the first song before the reload');
			await expect
				.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec, { timeout: 30_000 })
				.toBeGreaterThan(4);
			const firstEntry = (await serverPlayback(world.baseURL)).state.currentEntryId;

			if (cookie === 'lost') {
				// Core still holds the old page's socket (the shell's forwarder had not closed it), on the old cookie and
				// the page's storage id. Then the jar loses the cookie, and the reload mints a new one.
				const screen = await tv.evaluate(() => localStorage.getItem('encore:tv:screen'));
				expect(screen, 'the page keeps a storage id').toMatch(/^[A-Za-z0-9_-]{22}$/);
				const url = `${world.baseURL.replace(/^http/, 'ws')}/ws?role=tv&room=${world.code}&screen=${screen}`;
				const ws = new WebSocket(url, { headers: { cookie: `encore_tv=${world.tvCookie.value}` } });
				stale.push(ws);
				await new Promise((res, rej) => (ws.once('open', res), ws.once('error', rej)));
				await tv.context().clearCookies({ name: 'encore_tv' });
			}
			await tv.reload();
			await tv.locator(SEL.tvRoot).first().waitFor({ state: 'attached', timeout: 30_000 });
			await tapStage(tv);

			// The TV again, with no "Make this the TV": unmuted, and no copy line.
			await expect.poll(async () => (await playing(tv))?.muted, { timeout: 5_000 }).toBe(false);
			await expect(tv.getByText(/This screen is quiet|The TV is reconnecting/)).toHaveCount(0);
			// The old page's socket, still open, is not listed as a copy of its own (#1786).
			const { screens } = (await (await phone.request.get('/api/screens')).json()) as { screens: { isTv: boolean }[] };
			expect(screens.map((s) => s.isTv)).toEqual([true]);
			expect((await serverPlayback(world.baseURL)).state.currentEntryId, 'the reload ended the song').toBe(firstEntry);
			await awaitMix(tv, first, 'the song playing through the reload');

			// Mid-queue: the next song plays its OWN mix, not one loaded ahead for a different song.
			await expect
				.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId, { timeout: 60_000 })
				.not.toBe(firstEntry);
			await awaitMix(tv, next, 'the next song after the reload');
			expect((await playing(tv))?.muted).toBe(false);
		} finally {
			for (const ws of stale) ws.close();
			await worker.stop();
		}
	});
}
