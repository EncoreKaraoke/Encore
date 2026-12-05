// Proposal 33 PR 4: "Same song?" in the host's Manage. Two copies of one song pair up; the host keeps one in three
// taps and the other's queued turn moves to it; "They're different" is remembered. A guest gets none of it.
// On A-11's /admin/library since G-05's switch. See docs/SERVER.md#same-song.
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import type { Page, TestInfo } from '@playwright/test';
import type { Media } from '$lib/contract';

// The demo's sweet-caroline.wav again, under a karaoke video's name: the same song, the same length.
test.use({
	demoLibrary: [
		[...DEMO_LIBRARY, { file: 'Sweet Caroline [Karaoke].wav', seconds: 8, hz: [246.94, 311.13, 369.99] }],
		{ scope: 'test' }
	]
});

async function frame(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	for (const width of [390, 320]) {
		await page.setViewportSize({ width, height: 844 });
		const path = testInfo.outputPath(`${name}-${width}.png`);
		await page.screenshot({ path });
		await testInfo.attach(`${name}-${width}.png`, { path, contentType: 'image/png' });
	}
	await page.setViewportSize({ width: 390, height: 844 });
}

async function libraryIds(page: Page): Promise<string[]> {
	const body = (await page.request.get('/api/library').then((r) => r.json())) as { library: Media[] };
	return body.library.map((m) => m.id);
}

async function stage(world: World) {
	await startFakeWorker(world);
	const guest = await world.openPhone('Ana');
	await readySong(world, guest, 'caroline');
	await readySong(world, guest, 'Karaoke');
	const keepId = (await world.awaitDemoTrack('caroline')).id;
	const dropId = (await world.awaitDemoTrack('Karaoke')).id;
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	await host.goto('/admin/library');
	return { guest, host, keepId, dropId };
}

test('the host merges a pair in three taps and its queued turn moves to the kept song; a guest sees none of it', async ({
	world
}, testInfo) => {
	test.setTimeout(150_000);
	const { guest, host, keepId, dropId } = await stage(world);
	// The kept copy on stage, the dropped one waiting behind it. By id: "caroline" finds both copies. From two phones:
	// the first singer's phone is taken to their turn the moment their song starts.
	await queueReady(guest, 'caroline', keepId);
	await queueReady(await world.openPhone('Bea'), 'Karaoke', dropId);

	expect((await guest.request.get('/api/admin/library/same-song')).status()).toBe(403);
	await guest.goto('/admin/library');
	await expect(guest).not.toHaveURL(/\/admin\/library$/);

	// Tap 1: the pair.
	const toggle = host.getByRole('button', { name: /Same song\?/ });
	await expect(toggle).toHaveText(/Same song\?\s*1/);
	await toggle.click();
	const pair = host.locator('[data-testid="same-pair"]');
	await expect(pair).toHaveCount(1);
	const merge = pair.locator('[data-testid="same-merge"]');
	await expect(merge).toBeDisabled();
	await frame(host, testInfo, 'same-song');

	// Tap 2: the version that stays.
	await pair
		.locator('[data-testid="same-keep"]', { hasText: /caroline/i })
		.filter({ hasNotText: 'Karaoke' })
		.click();
	await expect(merge).toBeEnabled();
	await frame(host, testInfo, 'same-song-picked');

	// Tap 3: Merge.
	const answer = host.waitForResponse((r) => r.url().endsWith('/api/admin/library/merge'));
	await merge.click();
	const res = await answer;
	expect(res.status()).toBe(200);
	expect(((await res.json()) as { moved: number }).moved).toBe(1);
	await expect(toggle).toHaveCount(0);
	await expect(host.locator('[data-testid="same-song"]')).toHaveCount(0);
	await frame(host, testInfo, 'merged');

	const ids = await libraryIds(guest);
	expect(ids).toContain(keepId);
	expect(ids).not.toContain(dropId);
});

test("They're different: the pair goes and stays gone after a reload", async ({ world }, testInfo) => {
	test.setTimeout(150_000);
	const { host, keepId, dropId } = await stage(world);
	const toggle = host.getByRole('button', { name: /Same song\?/ });
	await toggle.click();
	await host.getByRole('button', { name: "They're different" }).click();
	await expect(toggle).toHaveCount(0);

	await host.reload();
	await expect(host.locator('[data-testid="manage-row"]').first()).toBeVisible();
	await expect(toggle).toHaveCount(0);
	expect(
		((await host.request.get('/api/admin/library/same-song').then((r) => r.json())) as { pairs: unknown[] }).pairs
	).toEqual([]);
	const ids = await libraryIds(host);
	expect(ids).toEqual(expect.arrayContaining([keepId, dropId]));
	await frame(host, testInfo, 'different');
});
