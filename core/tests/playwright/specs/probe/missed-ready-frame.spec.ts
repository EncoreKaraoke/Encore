// A PHONE THAT MISSES A SONG'S READY FRAME STILL SHOWS IT READY (#1071). Theo's song plays on the new TV; Maya's is
// being made behind it. Maya's phone proxies its socket and drops that song's `media:status` `ready` frame, as a flaky
// link would. The room-wide `queue:sync` the server sends at the same moment still arrives, with the song's catalog
// copy singable. On that sync alone, with no reconnect, her row on the Line's Mine view (H-02) must stop saying it
// is getting ready. (The new TV's board reads whole snapshots and has no "being made" row, so it has no ready frame to miss.)
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { legacyEvents } from '../../world/frames';
import { soundOn } from '../../world/tv-room';
import { openBrowseFromHome, openLine, queueReady, readySong } from '../../world/actors';
import { en } from '$lib/copy/en';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const PLAYING = 'caroline';
/** The new TV's top band, which names who is singing. */
const BAND = '[data-screen="T-04"] header.band';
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

test('a phone that misses the ready frame shows the song ready on the next sync (#1071)', async ({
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
		// Sound already pressed for (world/tv-room.ts), so T-07 never stands in for the stage.
		await tv.addInitScript(soundOn);
		await tv.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);

		const theo = await world.openPhone('Theo');
		await readySong(world, theo, PLAYING);
		await queueReady(theo, PLAYING);
		await expect(tv.locator(BAND)).toContainText(/Theo/, { timeout: 30_000 });

		const maya = await world.openPhone('Maya');
		const phoneWs = await dropReady(maya, made.id);
		await openBrowseFromHome(maya);
		await maya.locator(SEL.search).fill(MADE);
		const row = maya.locator(SEL.songRow).filter({ hasText: new RegExp(MADE, 'i') });
		await row.locator(SEL.singAction).first().click();
		// Leaving before the Add has taken would drop it. Wait as `queueReady` does.
		await expect(row.locator(SEL.added).first()).toBeVisible({ timeout: 15_000 });
		await openLine(maya);
		// The making state is a Mine row's sub-line (G-20 §5), so read the Mine view.
		await maya.getByRole('group', { name: en.line.show }).getByRole('button', { name: /^Mine/ }).click();
		const line = maya.locator('[data-region="line"]');
		await expect(line).toContainText(new RegExp(MADE, 'i'), { timeout: 15_000 });
		await expect(line.getByText(en.line.minePrep)).toHaveCount(1, { timeout: 15_000 });
		const sockets = phoneWs.sockets;

		// The job lands, and the phone's ready frame was dropped.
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
		await expect(tv.locator(BAND)).toContainText(/Theo/);
		await expect(line.getByText(en.line.minePrep), 'the phone still shows the song as being made').toHaveCount(0, {
			timeout: 10_000
		});
		await expect(line).toContainText(new RegExp(MADE, 'i'));
		// Corrected without a reconnect: the phone opened no other socket.
		expect(phoneWs.sockets).toBe(sockets);
	} finally {
		await worker.stop();
	}
});
