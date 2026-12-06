// Proposal 33 PR 2's bulk remake: the sound or the lyrics made again for several picked songs at once. Every song stays
// in the ready list while it is remade, each swaps to its own new files, the old ones go, and an open TV follows.
import { test, expect } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { SEL } from '../../world/selectors';
import { playedMedia } from '../../world/media';
import { tapStage } from './audio-probe-support';
import type { Page } from '@playwright/test';
import type { Media } from '$lib/contract';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const TRACKS = ['caroline', 'bohemian', 'prayer'];

async function library(page: Page): Promise<Media[]> {
	return ((await page.request.get('/api/library').then((r) => r.json())) as { library: Media[] }).library;
}

/** The admin's bulk remake on D-46's route (A-11's bulk bar is gone; the route stays). */
async function bulk(page: Page, action: 'remake' | 'remake-lyrics', mediaIds: string[]) {
	const res = await page.request.post('/api/admin/library/bulk', { data: { action, mediaIds } });
	expect(res.status()).toBe(200);
	return (await res.json()) as { done: string[]; afterTurn?: number; swapLive?: number };
}

test('bulk Sound again with a song in tonight’s queue: it waits for its turn, and the answer says so', async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	try {
		const guest = await world.openPhone('Ana');
		for (const track of TRACKS) await readySong(world, guest, track);
		const queuedId = (await world.awaitDemoTrack(TRACKS[0]!)).id;
		const before = (await library(guest)).find((m) => m.id === queuedId)!.instrumentalRef;
		await queueReady(guest, TRACKS[0]!);
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		const ids = await Promise.all(TRACKS.map(async (t) => (await world.awaitDemoTrack(t)).id));
		const out = await bulk(host, 'remake', ids);
		expect([out.done.length, out.afterTurn]).toEqual([3, 1]);
		// The other two are remade; the queued one keeps its stems across dispatch ticks.
		await expect
			.poll(
				async () =>
					(await library(guest)).filter(
						(m) => m.id !== queuedId && /-[0-9a-z]+-instrumental\./.test(m.instrumentalRef ?? '')
					).length,
				{ timeout: 60_000 }
			)
			.toBe(2);
		expect((await library(guest)).find((m) => m.id === queuedId)!.instrumentalRef).toBe(before);
	} finally {
		await worker.stop();
	}
});

test('bulk Lyrics again: three songs stay ready, one playing on the TV swaps its lyrics with no gap, old documents go', async ({
	world
}, testInfo) => {
	test.setTimeout(180_000);
	// A 40 s song, so the playing one is still on the TV when its remake lands.
	const worker = await startFakeWorker(world, { seconds: 40, slowMs: 600 });
	try {
		const guest = await world.openPhone('Ana');
		for (const track of TRACKS) await readySong(world, guest, track);
		const ids = await Promise.all(TRACKS.map(async (t) => (await world.awaitDemoTrack(t)).id));
		const before = new Map((await library(guest)).map((m) => [m.id, m.lyricsRef!]));
		expect([...before.values()].every(Boolean), 'a song had no lyrics to remake').toBe(true);

		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		// The first song plays on an open TV, its lyrics on screen, right before the tap.
		await queueReady(guest, TRACKS[0]!);
		const tv = await world.openTv();
		// Every lyrics document the TV reads: its turn's route (D-47), whose `?v=` moves with the words.
		const fetched: string[] = [];
		tv.on('response', (r) => r.ok() && /\/api\/tv\/turns\/[^/]+\/lyrics/.test(r.url()) && fetched.push(r.url()));
		await tapStage(tv);
		await tv.locator(`${SEL.tvLyricRow}[data-role="cur"]`).waitFor({ timeout: 30_000 });
		await tv.evaluate((row) => {
			const w = window as unknown as { rowCounts: number[] };
			w.rowCounts = [];
			setInterval(() => w.rowCounts.push(document.querySelectorAll(row).length), 25);
		}, SEL.tvLyricRow);

		const read = fetched.length;
		const out = await bulk(host, 'remake-lyrics', ids);
		// Not "after its turn": a lyrics remake is never held for the turn; it swaps in live.
		expect([out.done.length, out.swapLive]).toEqual([3, 1]);

		// THE CLAIM: every picked song is in the ready list at every 100 ms sample until all three have new lyrics.
		const missing: string[] = [];
		let samples = 0;
		const after = new Map<string, string>();
		const deadline = Date.now() + 120_000;
		while (Date.now() < deadline && after.size < ids.length) {
			const rows = new Map((await library(guest)).map((m) => [m.id, m]));
			samples++;
			for (const id of ids) {
				const ref = rows.get(id)?.lyricsRef;
				if (!rows.has(id)) missing.push(id);
				else if (ref && ref !== before.get(id)) after.set(id, ref);
			}
			await new Promise((r) => setTimeout(r, 100));
		}
		expect(after.size, 'not every picked song got new lyrics').toBe(ids.length);
		expect(samples, 'the remakes landed before they were sampled').toBeGreaterThan(5);
		expect(missing, 'a song left the ready list mid-remake').toEqual([]);

		// The playing song's new words reach the TV, never reloaded, with no sample of an empty lyrics screen (past
		// their first line they read as the old ones, so by fetch): it reads its turn's lyrics again only when their
		// version moves.
		await expect.poll(() => fetched.length, { timeout: 20_000 }).toBeGreaterThan(read);
		await tv.waitForTimeout(1_000);
		const counts = await tv.evaluate(() => (window as unknown as { rowCounts: number[] }).rowCounts);
		expect(counts.length, 'nothing was sampled').toBeGreaterThan(40);
		expect(counts.filter((n) => n === 0).length, 'a sample with no lyrics on the TV').toBe(0);
		const path = testInfo.outputPath('bulk-lyrics-tv.png');
		await tv.screenshot({ path });
		await testInfo.attach('bulk-lyrics-tv.png', { path, contentType: 'image/png' });

		for (const id of ids) {
			const ref = after.get(id)!;
			expect(ref).toMatch(new RegExp(`derived/lyrics/${id}-[0-9a-z]+(-.+)?\\.json$`));
			const doc = await guest.request.get(`/media/${ref}`);
			expect(doc.status()).toBe(200);
			expect((await doc.text()).length, `${ref} is empty`).toBeGreaterThan(2);
			await expect.poll(async () => (await guest.request.get(`/media/${before.get(id)}`)).status()).toBe(404);
		}
	} finally {
		await worker.stop();
	}
});

test('bulk Sound again: three picked songs stay ready, each gets new files, and the open TV plays one', async ({
	world
}, testInfo) => {
	// Slow enough that the three remakes span many 100 ms samples.
	const worker = await startFakeWorker(world, { slowMs: 600 });
	try {
		const guest = await world.openPhone('Ana');
		for (const track of TRACKS) await readySong(world, guest, track);
		const ids = await Promise.all(TRACKS.map(async (t) => (await world.awaitDemoTrack(t)).id));
		const before = new Map((await library(guest)).map((m) => [m.id, m.instrumentalRef!]));
		const tv = await world.openTv();

		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		expect((await bulk(host, 'remake', ids)).done.length).toBe(3);

		// THE CLAIM: every picked song is in the ready list at every 100 ms sample until all three have swapped.
		const missing: string[] = [];
		let samples = 0;
		const after = new Map<string, string>();
		const deadline = Date.now() + 90_000;
		while (Date.now() < deadline && after.size < ids.length) {
			const rows = new Map((await library(guest)).map((m) => [m.id, m]));
			samples++;
			for (const id of ids) {
				const ref = rows.get(id)?.instrumentalRef;
				if (!ref) missing.push(id);
				else if (ref !== before.get(id)) after.set(id, ref);
			}
			await new Promise((r) => setTimeout(r, 100));
		}
		expect(after.size, 'not every picked song was remade').toBe(ids.length);
		expect(samples, 'the remakes landed before they were sampled').toBeGreaterThan(5);
		expect(missing, 'a song left the ready list mid-remake').toEqual([]);

		for (const id of ids) {
			const ref = after.get(id)!;
			expect(ref).toMatch(new RegExp(`derived/stems/${id}-[0-9a-z]+-instrumental\\.`));
			expect((await guest.request.get(`/media/${ref}`)).status()).toBe(200);
			await expect.poll(async () => (await guest.request.get(`/media/${before.get(id)}`)).status()).toBe(404);
		}
		// Each its own job, so each its own tag.
		expect(new Set([...after.values()].map((r) => r.split('-')[1])).size).toBe(ids.length);

		// The TV, open all along, plays the new sound of a remade song.
		await queueReady(guest, TRACKS[0]!);
		const remade = after.get(ids[0]!)!;
		await expect
			.poll(async () => (await playedMedia(tv)).some((m) => m.src.includes(remade)), {
				timeout: 30_000,
				message: `the open TV never played ${remade}`
			})
			.toBe(true);
		// Past the Now singing card, onto the song itself.
		await expect(tv.getByText('Now singing')).toBeHidden({ timeout: 20_000 });
		const path = testInfo.outputPath('bulk-remake-tv.png');
		await tv.screenshot({ path });
		await testInfo.attach('bulk-remake-tv.png', { path, contentType: 'image/png' });
	} finally {
		await worker.stop();
	}
});
