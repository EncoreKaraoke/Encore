// A SCREEN THAT MISSES A SONG'S READY FRAME STILL SHOWS IT READY (#1071). Theo's song plays; Maya's is being made
// behind it. Maya's phone and a TV screen showing Up next each proxy their socket and drop that song's
// `media:status` `ready` frame, as a flaky link would. The room-wide `queue:sync` the server sends at the same moment
// still arrives, with the song's catalog copy singable. On that sync alone, with no reconnect, the phone's Queue tab
// must show an ordinary waiting row and the board must stop saying the karaoke is being made.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { legacyEvents } from '../../world/frames';
import { openBrowseFromHome, queueReady, readySong } from '../../world/actors';
import type { Page } from '@playwright/test';

const PLAYING = 'caroline';
const MADE = 'bohemian';

/** Proxies every socket the page opens from now on, dropping one song's `ready` frame. Counts sockets and drops. */
async function dropReady(page: Page, mediaId: string) {
	const seen = { sockets: 0, dropped: 0 };
	await page.routeWebSocket(/\/ws/, (ws) => {
		seen.sockets++;
		const server = ws.connectToServer();
		ws.onMessage((m) => server.send(m));
		server.onMessage((m) => {
			type Ev = { type?: string; status?: string; mediaId?: string };
			const isReady = (e: Ev) => e.type === 'media:status' && e.status === 'ready' && e.mediaId === mediaId;
			const events = legacyEvents(m) as Ev[];
			if (!events.some(isReady)) return ws.send(m);
			seen.dropped++;
			const f = JSON.parse(String(m)) as { t?: string; legacy?: Ev[] };
			// A raw frame is dropped whole; a delta keeps its other events (the sync with it), its deltas and its rev, so
			// only the ready frame goes missing, as on a flaky link that lost that one event.
			if (f.t === 'delta') ws.send(JSON.stringify({ ...f, legacy: f.legacy!.filter((e) => !isReady(e)) }));
		});
	});
	return seen;
}

test('a TV screen and a phone that miss the ready frame show the song ready on the next sync (#1071)', async ({
	world,
	browser
}) => {
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world, { seconds: 120, slowMs: 2_500 });
	try {
		const made = await world.awaitDemoTrack(MADE);
		const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
		await tvCtx.addCookies([world.tvCookie]);
		const tv = await tvCtx.newPage();
		await tv.goto(`/tv?room=${encodeURIComponent(world.code)}`);
		// A second screen showing Up next: the TV surface that says a waiting turn is being made while a song plays.
		const boardCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
		const board = await boardCtx.newPage();
		const boardWs = await dropReady(board, made.id);
		await board.goto(`/tv?room=${encodeURIComponent(world.code)}&show=board`);

		const theo = await world.openPhone('Theo');
		await readySong(world, theo, PLAYING);
		await queueReady(theo, PLAYING);
		await expect(tv.locator('.lower-third')).toContainText(/Theo/, { timeout: 30_000 });

		const maya = await world.openPhone('Maya');
		const phoneWs = await dropReady(maya, made.id);
		await openBrowseFromHome(maya);
		await maya.locator(SEL.search).fill(MADE);
		const row = maya.locator(SEL.songRow).filter({ hasText: new RegExp(MADE, 'i') });
		await row.locator(SEL.singAction).first().click();
		// The turn is added after the process POST answers; leaving first would drop it. Wait as `queueReady` does.
		await expect(row.locator(SEL.addAction).first()).toBeDisabled({ timeout: 15_000 });
		await maya.goto('/queue');
		await expect(maya.locator(SEL.processing)).toHaveCount(1, { timeout: 15_000 });
		const turn = board.locator('.board li', { hasText: new RegExp(MADE, 'i') });
		await expect(turn).toContainText('making the karaoke', { timeout: 15_000 });
		const sockets = { phone: phoneWs.sockets, board: boardWs.sockets };

		// The job lands, and both screens' ready frames were dropped.
		await expect
			.poll(
				async () => {
					const body = (await maya.request.get('/api/library').then((r) => r.json())) as {
						library: { id: string; stemStatus?: string; lyricsStatus?: string }[];
					};
					const m = body.library.find((x) => x.id === made.id);
					return m?.stemStatus === 'ready' && m?.lyricsStatus === 'ready';
				},
				{ timeout: 90_000, message: 'the song never finished processing' }
			)
			.toBe(true);
		await expect.poll(() => [phoneWs.dropped > 0, boardWs.dropped > 0], { timeout: 10_000 }).toEqual([true, true]);

		// THE CLAIM: Theo is still singing, so Maya's turn is still waiting, and both screens show it ready.
		await expect(tv.locator('.lower-third')).toContainText(/Theo/);
		// Soft, so a run where neither screen recovers reports both.
		await expect
			.soft(maya.locator(SEL.processing), 'the phone still shows the song as being made')
			.toHaveCount(0, { timeout: 10_000 });
		await expect(maya.locator(SEL.queueTitle, { hasText: new RegExp(MADE, 'i') })).toHaveCount(1);
		await expect
			.soft(turn, 'the board still says the karaoke is being made')
			.not.toContainText('making the karaoke', { timeout: 10_000 });
		// Corrected without a reconnect: neither screen opened another socket.
		expect({ phone: phoneWs.sockets, board: boardWs.sockets }).toEqual(sockets);
	} finally {
		await worker.stop();
	}
});
