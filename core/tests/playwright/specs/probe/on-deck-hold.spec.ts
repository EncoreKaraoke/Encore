// A REORDER NEVER SILENTLY STEALS ON DECK, in a real room: a TV and three phones. Maya is singing. The
// line is Theo `believin`, Ana `prayer`, Ana `brightside`. Then Maya moves Ana's `brightside` from 3rd to the top.
//
// A move that landed 1st would put Ana's second song ahead of Theo's first and flip the TV's "Then" (T-04's header,
// with `next: always`) to Ana. The server holds the On deck row for its singer (proposal 14), so Theo stays first and
// "Then Theo" never moves. The move is the `line.move` the line's grip sends (G-20), sent past the grip's own bounds, so
// what is measured is the server's hold. The grip's side (no grip on someone else's On deck row) is line.spec.ts's
// G-20-AT-07.
import { test, expect, type World } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { openLine, queueReady, readySong } from '../../world/actors';
import { putRoom } from '../../world/reactions';
import type { Page } from '@playwright/test';

const STAGE = 'main.scene[data-screen="T-04"]';
/** T-04's header naming who's next, "Then <Name>", which D-44's `next: always` keeps up all song (#6054). */
const NEXT = `${STAGE} [data-tv-header] [data-then]`;

const SECS = 60;
test.use({
	// D-20 reads a phone with no socket as away only after 60 s (`AWAY_AFTER_MS`); the away test needs it sooner.
	coreEnv: { ENCORE_AWAY_AFTER_MS: '2000' },
	demoLibrary: [
		[
			...DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })),
			{ file: 'mr-brightside.wav', seconds: SECS, hz: [207.65, 261.63, 311.13] }
		],
		{ scope: 'test' }
	]
});

const SONGS = ['believin', 'prayer', 'brightside'];
/** The room's line as the server sends `page` it (D-01's snapshot, turns in line order), by song. Read off the wire
 *  rather than the Line: its Everyone view lists only turns with a place, so Ana's second-round song has no row. */
async function line(page: Page): Promise<{ id: string; song: string }[]> {
	const room = await page.evaluate(
		() =>
			new Promise<{ turns: { id: string; songId: string }[]; songs: { id: string; title: string }[] }>(
				(resolve, reject) => {
					const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
					ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
					ws.onmessage = (m) => {
						const f = JSON.parse(String(m.data));
						if (f.t !== 'snapshot') return;
						ws.close();
						resolve(f.room);
					};
					ws.onerror = () => reject(new Error('snapshot socket failed'));
				}
			)
	);
	const title = new Map(room.songs.map((s) => [s.id, s.title.toLowerCase()]));
	return room.turns.map((t) => {
		const name = title.get(t.songId) ?? t.songId;
		return { id: t.id, song: SONGS.find((s) => name.includes(s)) ?? name };
	});
}

const order = async (page: Page) => (await line(page)).map((t) => t.song);

/** D-05's `line.move` to the top for the turn of `song`, on a new socket from this page (its own session cookie).
 *  Resolves with the server's answer: `ack`, or `reject` and its code. */
async function moveToTop(page: Page, song: string): Promise<{ t: string; code?: string }> {
	const turnId = (await line(page)).find((t) => t.song === song)?.id;
	expect(turnId, `no turn in the line for ${song}`).toBeTruthy();
	return page.evaluate(
		(turnId) =>
			new Promise<{ t: string; code?: string }>((resolve, reject) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
				ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
				ws.onmessage = (m) => {
					const f = JSON.parse(String(m.data));
					if (f.t === 'snapshot')
						ws.send(
							JSON.stringify({ t: 'cmd', opId: crypto.randomUUID(), op: { op: 'line.move', turnId, toIndex: 0 } })
						);
					if (f.t === 'ack' || f.t === 'reject') {
						ws.close();
						resolve(f.t === 'reject' ? { t: f.t, code: f.code } : { t: f.t });
					}
				};
				ws.onerror = () => reject(new Error('line.move socket failed'));
			}),
		turnId!
	);
}

/** The move is refused (`entryOpRefusal`: on deck is held, sent as `stale`), so the line stays as it started. The turn
 *  id comes from the live snapshot, so `stale` can only be the hold. */
const REFUSED = { t: 'reject', code: 'stale' };

async function room(world: World) {
	const worker = await startFakeWorker(world, { seconds: SECS });
	const maya = await world.openPhone('Maya');
	const theo = await world.openPhone('Theo');
	const ana = await world.openPhone('Ana');
	for (const q of ['caroline', 'believin', 'prayer', 'brightside']) await readySong(world, maya, q);
	await putRoom(maya, { tvOnScreen: { next: 'always' } });
	const tv = await world.openTv();
	await queueReady(maya, 'caroline');
	await expect(tv.locator(STAGE)).toBeVisible({ timeout: 30_000 });
	await queueReady(theo, 'believin');
	await queueReady(ana, 'prayer');
	await queueReady(ana, 'brightside');
	return { worker, maya, theo, ana, tv };
}

test('someone else`s move to the top stays under the On deck row, and the TV never moves', async ({
	world
}, testInfo) => {
	test.setTimeout(4 * 60_000);
	/** Stills for the PR, not assertions: each screen before the move and 3 s after it. */
	const shoot = (step: string, pages: Record<string, Page>) =>
		Promise.all(Object.entries(pages).map(([n, p]) => p.screenshot({ path: testInfo.outputPath(`${step}-${n}.png`) })));
	const { worker, maya, theo, ana, tv } = await room(world);
	try {
		for (const p of [maya, ana]) await openLine(p);
		await expect.poll(() => order(ana)).toEqual(SONGS);
		await expect(tv.locator(NEXT)).toContainText('Theo');
		await shoot('before', { tv, maya, theo, ana });

		expect(await moveToTop(maya, 'brightside')).toEqual(REFUSED);

		// Theo's turn and the TV: nothing moved, which is the point. Sampled across 3 s, not once.
		for (const ms of [300, 700, 2000]) {
			await maya.waitForTimeout(ms);
			// The room's order, read on Ana's phone (an observer, so the server's broadcast): Theo is still first.
			expect(await order(ana), `${ms} ms after the move`).toEqual(SONGS);
			await expect(tv.locator(NEXT)).toContainText('Theo');
		}
		await shoot('after', { tv, maya, theo, ana });
	} finally {
		await worker.stop().catch(() => {});
	}
});

test('the hold stays while the On deck singer`s phone is away (the owner`s ruling): the same move stays under him', async ({
	world
}) => {
	test.setTimeout(4 * 60_000);
	const { worker, maya, theo, ana, tv } = await room(world);
	try {
		for (const p of [maya, ana]) await openLine(p);
		// Theo's phone goes in a pocket: past D-20's (shortened) away window, the room reads him as away.
		await theo.context().close();
		await maya.waitForTimeout(5_000);

		expect(await moveToTop(maya, 'brightside')).toEqual(REFUSED);
		await maya.waitForTimeout(1_000);
		expect(await order(ana)).toEqual(SONGS);
		await expect(tv.locator(NEXT)).toContainText('Theo');
	} finally {
		await worker.stop().catch(() => {});
	}
});
