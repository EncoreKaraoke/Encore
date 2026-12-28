// P22 — A HUNG JOB BECOMES A FAILED SONG. A worker that accepts the stems job, reports once and then goes quiet
// with its socket open is what the real worker does once its keepalive ceiling has passed on a step nothing
// could kill (worker/encore_worker/transport/client.py `keepalive`). The fake is JavaScript, so this proves core
// and the line's row (G-20); the Python watchdog and ceiling are proven by the worker's own unit tests.
//
// THE CLOCK IS CORE'S OWN. Nothing is shortened: each attempt waits out the 30s progress lease plus a 3s reaper
// tick, and the job has 3 attempts (jobs/repository.ts), so the song reads failed after about 100s. Before the
// ceiling existed the worker's timer refreshed that lease forever and the song said "Making karaoke…" all night.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, openLine } from '../../world/actors';
import { WebSocket } from 'ws';
import { HELLO, RoomFold } from '../../world/frames';
import { en } from '$lib/copy/en';

/** 3 attempts × (30s lease + 3s reaper tick), the redispatches between them, and margin for a loaded box. */
const FAILED_WITHIN_MS = 150_000;

test('a worker that goes quiet mid-separation leaves a failed song, not an endless "Making karaoke…"', async ({
	world
}) => {
	test.setTimeout(FAILED_WITHIN_MS + 60_000);
	// `fetch:ytdlp` is what a YouTube source routes as; the fake fetch writes a tone, then stems hangs.
	const worker = await startFakeWorker(world, { hang: 'stems', capabilities: ['fetch:ytdlp', 'stems', 'align'] });
	// The song's state on the room's wire (`Song.state`: prep, then cant once making it failed for good).
	const statuses: string[] = [];
	const room = new RoomFold();
	const ws = new WebSocket(`${world.baseURL.replace(/^http/, 'ws')}/ws?role=phone`);
	await new Promise<void>((resolve, reject) => {
		ws.once('open', () => resolve());
		ws.once('error', (err) => reject(err));
	});
	// A socket hears the room only after its hello is answered (D-01).
	ws.send(HELLO);
	ws.on('message', (raw: Buffer | string) => {
		for (const d of room.push(raw))
			if (d.type === 'song.upsert' && /caroline/i.test(d.song.title)) statuses.push(d.song.state);
	});
	try {
		const maya = await world.openPhone('Maya');
		await openBrowseFromHome(maya);
		await maya.locator(SEL.search).fill('sweet caroline');
		await maya
			.locator(SEL.songRow)
			.filter({ hasText: /caroline/i })
			.locator(SEL.singAction)
			.first()
			.press('Enter');

		await expect
			.poll(() => statuses.includes('cant'), {
				timeout: FAILED_WITHIN_MS,
				intervals: [1_000],
				message: `the hung job never failed; saw [${statuses.join(' → ')}]\n\n${worker.log()}`
			})
			.toBe(true);
		const hangs = worker
			.log()
			.split('\n')
			.filter((l) => l.includes('hanging stems'));
		expect(hangs.length, 'each attempt was given to the worker and hung').toBeGreaterThanOrEqual(2);

		// The drawer's line (G-20): her row says her song can't be made.
		await openLine(maya);
		await expect(maya.locator('[data-line-row].err', { hasText: /caroline/i })).toContainText(en.nowbar.cantMake, {
			timeout: 5_000
		});
	} finally {
		ws.close();
		await worker.stop();
	}
});
