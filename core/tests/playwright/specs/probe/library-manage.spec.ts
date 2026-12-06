// Proposal 33 PR 1's library management on its D-46 routes: rename, keep and delete with Undo. A-12 drives them from
// its page (a12-song-fix.spec.ts); this holds what the server must do under them. See docs/SERVER.md#managing-the-library.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';
import type { Media } from '$lib/contract';

async function libraryIds(page: Page): Promise<string[]> {
	const body = (await page.request.get('/api/library').then((r) => r.json())) as { library: Media[] };
	return body.library.map((m) => m.id);
}

test('a guest gets none of it; the admin renames, keeps, deletes and undoes', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const guest = await world.openPhone('Ana');
		await readySong(world, guest, 'caroline');
		const id = (await world.awaitDemoTrack('caroline')).id;
		const song = `/api/admin/library/${id}`;
		expect((await guest.request.get('/api/admin/library')).status()).toBe(403);
		expect((await guest.request.delete(song)).status()).toBe(403);

		const host = await world.openPhone('Host');
		await world.becomeHost(host);

		// Rename: the guest's search follows.
		expect((await host.request.patch(song, { data: { title: 'Renamed By Host' } })).status()).toBe(200);
		await guest.goto('/search');
		await guest.locator(SEL.search).fill('Renamed');
		await expect(guest.locator(SEL.songCard, { hasText: 'Renamed By Host' }).first()).toBeVisible();

		// Keep: the server refuses to delete a kept song.
		expect((await host.request.put(`${song}/keep`, { data: { kept: true } })).status()).toBe(200);
		expect((await host.request.delete(song)).status()).toBe(409);
		expect((await host.request.put(`${song}/keep`, { data: { kept: false } })).status()).toBe(200);

		// Delete, then Undo inside the window: the song is back and nothing was removed.
		const first = (await (await host.request.delete(song)).json()) as { data: { undo: string } };
		expect(await libraryIds(host)).not.toContain(id);
		expect((await host.request.post(`${song}/restore`, { data: { undo: first.data.undo } })).status()).toBe(200);
		expect(await libraryIds(host)).toContain(id);

		// Delete and let the window close: the song's files go, the library-folder file stays.
		expect((await host.request.delete(song)).status()).toBe(200);
		// During the window the song is offered nowhere: not in search.
		const search = (await (await guest.request.get('/api/search?q=caroline')).json()) as Record<string, Media[]>;
		expect(
			Object.values(search)
				.flat()
				.some((m) => m?.id === id)
		).toBe(false);
		expect(existsSync(join(world.mediaDir, 'meta', `${id}.json`))).toBe(true);
		await expect.poll(() => existsSync(join(world.mediaDir, 'meta', `${id}.json`)), { timeout: 20_000 }).toBe(false);
		expect(readdirSync(join(world.mediaDir, 'library')).some((f) => f.includes('caroline'))).toBe(true);
		expect((await host.request.post(`${song}/restore`, { data: { undo: 'x' } })).status()).toBe(410);
	} finally {
		await worker.stop();
	}
});

test("a song in tonight's queue cannot be deleted, and a rename reaches the TV at once", async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const tv = await world.openTv();
		const guest = await world.openPhone('Bo');
		await readySong(world, guest, 'bohemian');
		await readySong(world, guest, 'prayer');
		const id = (await world.awaitDemoTrack('prayer')).id;
		// Two turns, so the second is still waiting while the first plays. From two phones: the first singer's phone is
		// taken to their turn the moment their song starts.
		await queueReady(guest, 'bohemian');
		await queueReady(await world.openPhone('Bea'), 'prayer');

		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		const refused = await host.request.delete(`/api/admin/library/${id}`);
		expect(refused.status()).toBe(409);
		expect(((await refused.json()) as { detail?: { reason?: string } }).detail?.reason).toBe('queued');

		const renamed = await host.request.patch(`/api/admin/library/${id}`, { data: { title: 'Prayer Renamed' } });
		expect(renamed.status()).toBe(200);
		await expect(tv.getByText('Prayer Renamed').first()).toBeVisible({ timeout: 5_000 });
	} finally {
		await worker.stop();
	}
});
