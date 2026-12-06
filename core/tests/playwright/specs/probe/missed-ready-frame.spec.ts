// A SCREEN THAT MISSES A SONG'S READY FRAME STILL SHOWS IT READY (#1071). Theo's song plays; Maya's is being made
// behind it. Maya's phone proxies its socket and drops that song's `media:status` `ready` frame, as a flaky link
// would. The room-wide `queue:sync` the server sends at the same moment still arrives, with the song's catalog copy
// singable. On that sync alone, with no reconnect, the phone's Queue tab must show an ordinary waiting row.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { legacyEvents } from '../../world/frames';
import { openBrowseFromHome, queueReady, readySong } from '../../world/actors';
import { serverPlayback } from './audio-probe-support';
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

// The new TV. WAS also "a TV screen showing Up next (`/tv?show=board`) that misses the frame": that arm has no
// equivalent there, so it is gone from the test. The new TV hears no `media:status` frame at all (its wire is the
// snapshot's rev-numbered deltas, and a gap in the revs re-syncs it), and it takes no `?show=`; the host makes a
// screen the board (T-13).
test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

test('a phone that misses the ready frame shows the song ready on the next sync (#1071)', async ({ world }) => {
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world, { seconds: 120, slowMs: 2_500 });
	try {
		const made = await world.awaitDemoTrack(MADE);
		const tv = await world.openTv();

		const theo = await world.openPhone('Theo');
		await readySong(world, theo, PLAYING);
		await queueReady(theo, PLAYING);
		await expect(tv.locator(SEL.tvStage)).toBeVisible({ timeout: 30_000 });

		const maya = await world.openPhone('Maya');
		const phoneWs = await dropReady(maya, made.id);
		await openBrowseFromHome(maya);
		await maya.locator(SEL.search).fill(MADE);
		const row = maya.locator(SEL.songRow).filter({ hasText: new RegExp(MADE, 'i') });
		await row.locator(SEL.singAction).first().click();
		// Leaving before the Add has taken would drop it. Wait as `queueReady` does.
		await expect(row.locator(SEL.added).first()).toBeVisible({ timeout: 15_000 });
		await maya.goto('/queue');
		await expect(maya.locator(SEL.processing)).toHaveCount(1, { timeout: 15_000 });
		const sockets = phoneWs.sockets;
		const theoTurn = (await serverPlayback(world.baseURL)).state.currentEntryId;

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
		await expect.poll(() => phoneWs.dropped > 0, { timeout: 10_000 }).toBe(true);

		// THE CLAIM: Theo is still singing, so Maya's turn is still waiting, and the phone shows it ready.
		expect((await serverPlayback(world.baseURL)).state.currentEntryId, "Theo's song is still on").toBe(theoTurn);
		await expect(tv.locator(SEL.tvStage)).toBeVisible();
		await expect(maya.locator(SEL.processing), 'the phone still shows the song as being made').toHaveCount(0, {
			timeout: 10_000
		});
		await expect(maya.locator(SEL.queueTitle, { hasText: new RegExp(MADE, 'i') })).toHaveCount(1);
		// Corrected without a reconnect: the phone opened no other socket.
		expect(phoneWs.sockets).toBe(sockets);
	} finally {
		await worker.stop();
	}
});
