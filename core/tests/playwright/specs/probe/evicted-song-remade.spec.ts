// #1153: AN EVICTED SONG IS MADE AGAIN, NOT CALLED READY. A song is made, the host reboots with a disk cap that
// evicts its stems, and a guest picks it again. Before the fix the pick ran no job and answered `ready` over
// deleted files. Now no screen calls it ready, the pick runs the process, and the TV plays it.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import { playedMedia } from '../../world/media';
import { adminGet } from '../../world/core';
import { processTrack, queueReadyTrack, TRACKS } from './audio-probe-support';
import type { Page } from '@playwright/test';

const track = TRACKS.caroline;

/** The new TV's song: the element it played last (a detached `new Audio()`, so not in the DOM). */
const audio = (tv: Page) =>
	playedMedia(tv)
		.then((m) => m.at(-1))
		.then((m) => m && { t: m.currentTime, paused: m.paused })
		.catch(() => null);

async function readyIds(baseURL: string): Promise<{ search: string[]; library: string[] }> {
	const search = (await adminGet(baseURL, `/api/search?q=${track.q}&source=local`).then((r) => r.json())) as {
		ready?: { id: string }[];
	};
	const library = (await fetch(`${baseURL}/api/library`).then((r) => r.json())) as { library: { id: string }[] };
	return { search: (search.ready ?? []).map((m) => m.id), library: library.library.map((m) => m.id) };
}

// A file-backed DB so the reboot keeps the job rows, and a 1-byte cap so the boot pass evicts the song.
test.use({ coreEnv: { ENCORE_EPHEMERAL: '0', ENCORE_MEDIA_MAX_GB: '0.000000001' } });

test('evict, re-pick: the song is made again and plays', async ({ world }) => {
	test.setTimeout(180_000);
	let worker = await startFakeWorker(world);
	const maya = await world.openPhone('Maya');
	let made: Awaited<ReturnType<typeof processTrack>>;
	try {
		made = await processTrack(maya, world.baseURL, track);
	} finally {
		await worker.stop();
	}
	const stems = join(world.mediaDir, ...made.instrumentalRef.split('/'));
	expect(existsSync(stems)).toBe(true);

	await world.core.restart();
	await expect
		.poll(() => world.core.log().includes('retention: evicted derived artifacts'), { timeout: 30_000 })
		.toBe(true);
	expect(existsSync(stems), 'eviction deleted the stems').toBe(false);
	// Search (the phone's Sing tab) and Library both say it needs making.
	expect(await readyIds(world.baseURL)).toEqual({ search: [], library: [] });

	worker = await startFakeWorker(world);
	try {
		const res = await maya.request.post('/api/process', { data: { mediaId: made.id } });
		const body = (await res.json()) as { alreadyReady?: boolean; job?: { status: string } };
		expect(res.status()).toBe(200);
		expect(body.alreadyReady, 'the pick called deleted stems ready').toBeFalsy();
		expect(body.job?.status, 'the pick handed back the finished job').not.toBe('ready');

		const remade = await processTrack(maya, world.baseURL, track);
		expect(existsSync(join(world.mediaDir, ...remade.instrumentalRef.split('/')))).toBe(true);

		const tv = await world.openTv();
		await maya.goto('/');
		await openBrowseFromHome(maya);
		await queueReadyTrack(maya, track);
		await expect.poll(async () => (await audio(tv))?.paused, { timeout: 30_000 }).toBe(false);
		await expect.poll(async () => (await audio(tv))?.t ?? 0, { timeout: 10_000 }).toBeGreaterThan(0.5);
	} finally {
		await worker.stop();
	}
});

// #1162: the "+" on a stale Library row is a plain queue add, which never reaches /api/process. It must still make
// the evicted song, so the turn plays without anyone tapping Try again.
test('evict, then a stale "+": the add makes the song and its turn plays', async ({ world }) => {
	test.setTimeout(180_000);
	let worker = await startFakeWorker(world);
	const maya = await world.openPhone('Maya');
	let made: Awaited<ReturnType<typeof processTrack>>;
	try {
		made = await processTrack(maya, world.baseURL, track);
	} finally {
		await worker.stop();
	}
	await world.core.restart();
	await expect
		.poll(() => world.core.log().includes('retention: evicted derived artifacts'), { timeout: 30_000 })
		.toBe(true);

	worker = await startFakeWorker(world);
	try {
		const tv = await world.openTv();
		await maya.goto('/');
		const me = (await (await maya.request.get('/api/me')).json()) as { singer: { id: string } };
		// The tap as the phone sends it: one queue add over its socket, with no /api/process before it.
		await maya.evaluate(
			({ mediaId, singerId }) =>
				new Promise<void>((resolve, reject) => {
					const ws = new WebSocket(`ws://${location.host}/ws?role=phone`);
					ws.onopen = () => {
						const entry = {
							id: crypto.randomUUID(),
							mediaId,
							singerId,
							status: 'queued',
							addedAt: Date.now(),
							rotationSeq: 0
						};
						ws.send(
							JSON.stringify({
								type: 'queue:command',
								command: { clientOpId: crypto.randomUUID(), op: { op: 'line.add', entry } }
							})
						);
						setTimeout(() => (ws.close(), resolve()), 500);
					};
					ws.onerror = () => reject(new Error('raw socket failed'));
				}),
			{ mediaId: made.id, singerId: me.singer.id }
		);
		await expect
			.poll(async () => (await audio(tv))?.paused, { timeout: 60_000, message: 'the turn never played: a dead turn' })
			.toBe(false);
		await expect.poll(async () => (await audio(tv))?.t ?? 0, { timeout: 10_000 }).toBeGreaterThan(0.5);
	} finally {
		await worker.stop();
	}
});

// shortcut: no test of an open phone seeing an evicted song leave a list live. The phone's /library page went in
// #2966, and no new phone screen draws the room store's live library. Add one if a phone screen lists it again.
