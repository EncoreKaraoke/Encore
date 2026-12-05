// Proposal 33 PR 1: the admin's Manage, on A-11's /admin/library since G-05's switch deleted the Ready shelf it lived
// on, and a guest's with none of it. See docs/SERVER.md#managing-the-library.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import type { Page, TestInfo } from '@playwright/test';
import type { Media } from '$lib/contract';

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

test('a guest sees no Manage; the host renames, keeps, deletes and undoes', async ({ world }, testInfo) => {
	const worker = await startFakeWorker(world);
	try {
		const guest = await world.openPhone('Ana');
		await readySong(world, guest, 'caroline');
		const id = (await world.awaitDemoTrack('caroline')).id;

		// THE GUEST: no admin library, and none of its API.
		await guest.goto('/admin/library');
		await expect(guest).not.toHaveURL(/\/admin\/library$/);
		await expect(guest.locator('[data-testid="manage-row"], [data-testid="song-size"]')).toHaveCount(0);
		expect((await guest.request.get('/api/admin/library/sizes')).status()).toBe(403);

		// THE ADMIN.
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		await host.goto('/admin/library');
		const row = host.locator('[data-testid="manage-row"]').first();
		await expect(row.locator('[data-testid="song-size"]')).toHaveText(/\d+ MB/);
		await frame(host, testInfo, 'manage');

		await row.locator('button.open').click();
		const sheet = host.locator('[data-testid="song-sheet"]');
		await expect(sheet).toContainText('sung 0 times');
		await frame(host, testInfo, 'song-sheet');

		// Rename: the guest's search follows.
		await sheet.getByRole('button', { name: 'Change name' }).click();
		await sheet.getByLabel('Title').fill('Renamed By Host');
		await sheet.getByRole('button', { name: 'Save' }).click();
		await expect(row).toContainText('Renamed By Host');
		await guest.goto('/search');
		await guest.locator(SEL.search).fill('Renamed');
		await expect(guest.locator(SEL.songCard, { hasText: 'Renamed By Host' }).first()).toBeVisible();

		// Keep: a kept song's Delete is locked, and the server refuses one.
		await sheet.getByRole('switch').click();
		await expect(row).toContainText('Kept');
		await expect(sheet.getByRole('button', { name: 'Delete, once Keep is off' })).toBeDisabled();
		expect((await host.request.delete(`/api/admin/library/${id}`)).status()).toBe(409);
		await sheet.getByRole('switch').click();
		await expect(row).not.toContainText('Kept');

		// Delete, then Undo inside the window: the song is back and nothing was removed.
		await sheet.getByRole('button', { name: 'Delete' }).click();
		await expect(host.locator('[data-testid="manage-row"]')).toHaveCount(0);
		await expect(host.getByText('Your file stays in the library folder')).toBeVisible();
		await frame(host, testInfo, 'deleted-toast');
		await host.getByRole('button', { name: 'Undo' }).click();
		await expect(host.locator('[data-testid="manage-row"]')).toHaveCount(1);
		expect(await libraryIds(host)).toContain(id);

		// Delete and let the window close: the song's files go, the library-folder file stays.
		await host.locator('[data-testid="manage-row"] button.open').click();
		await host.getByRole('button', { name: 'Delete' }).click();
		// Polled: the click returns before the delete request has landed.
		await expect.poll(() => libraryIds(guest)).not.toContain(id);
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
		expect((await host.request.post(`/api/admin/library/${id}/restore`, { data: { undo: 'x' } })).status()).toBe(410);
	} finally {
		await worker.stop();
	}
});

test('bulk: pick songs, Keep them, Select all and Delete with one Undo; a kept song stays', async ({
	world
}, testInfo) => {
	const worker = await startFakeWorker(world);
	try {
		const guest = await world.openPhone('Cy');
		for (const track of ['caroline', 'bohemian', 'prayer', 'believin']) await readySong(world, guest, track);
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		await host.goto('/admin/library');
		const rows = host.locator('[data-testid="manage-row"]');
		await expect(rows).toHaveCount(4);
		const bar = host.locator('[data-testid="bulk-bar"]');
		await expect(bar).toHaveCount(0);

		// Two picked: the bar names the count, inside the screen.
		await rows.nth(0).getByRole('checkbox').click();
		await rows.nth(1).getByRole('checkbox').click();
		await expect(bar).toContainText('2 picked');
		const barBox = await bar.boundingBox();
		expect(barBox && barBox.y + barBox.height).toBeLessThanOrEqual(844);
		await frame(host, testInfo, 'two-picked');

		// Keep both, then the bar offers Keep off.
		await bar.getByRole('button', { name: 'Keep', exact: true }).click();
		await expect(rows.filter({ hasText: 'Kept' })).toHaveCount(2);
		await expect(bar.getByRole('button', { name: 'Keep off' })).toBeVisible();
		await bar.getByRole('button', { name: 'Keep off' }).click();
		await expect(rows.filter({ hasText: 'Kept' })).toHaveCount(0);

		// Down to one pick. (A facet change drops the picks too; the demo songs carry no artist or tag to pick by.)
		await expect(bar).toContainText('2 picked');
		await rows.nth(1).getByRole('checkbox').click();
		await expect(bar).toContainText('1 picked');

		// Keep just one, then Select all and Delete: the kept one stays and the toast says so.
		await bar.getByRole('button', { name: 'Keep', exact: true }).click();
		await expect(rows.filter({ hasText: 'Kept' })).toHaveCount(1);
		await host.getByTestId('pick-all').click();
		await expect(bar).toContainText('4 picked');
		await bar.getByRole('button', { name: 'Delete' }).click();
		await expect(host.getByText('3 songs deleted')).toBeVisible();
		await expect(host.getByText('1 song stayed: kept, or in tonight')).toBeVisible();
		await expect(rows).toHaveCount(1);
		await expect(bar).toHaveCount(0); // out of the Undo toast's way
		// The focused button left with the bar; focus lands on a control that stays.
		await expect(host.getByTestId('pick-all')).toBeFocused();
		// The frame shows the settled toast, not its slide-in.
		await host
			.locator('[data-sonner-toast]')
			.first()
			.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
		await frame(host, testInfo, 'bulk-deleted-toast');

		// One bulk Undo of 3 songs brings all of them back.
		await host.getByRole('button', { name: 'Undo' }).click();
		await expect(rows).toHaveCount(4);
		await expect(host.getByTestId('pick-all')).toBeFocused();
		expect((await libraryIds(guest)).length).toBe(4);

		// Delete the whole library: the page says it is empty.
		await rows.filter({ hasText: 'Kept' }).getByRole('checkbox').click();
		await bar.getByRole('button', { name: 'Keep off' }).click();
		await expect(rows.filter({ hasText: 'Kept' })).toHaveCount(0);
		await host.getByTestId('pick-all').click();
		await expect(bar).toContainText('4 picked');
		await bar.getByRole('button', { name: 'Delete' }).click();
		await expect(host.getByText('4 songs deleted')).toBeVisible();
		await expect(rows).toHaveCount(0);
		await expect(host.getByText('No ready songs yet.')).toBeVisible();
	} finally {
		await worker.stop();
	}
});

test("a song in tonight's queue cannot be deleted, and a rename reaches the TV at once", async ({
	world
}, testInfo) => {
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

		// The shortest phone: the opened sheet's message is on screen without a scroll.
		await host.setViewportSize({ width: 320, height: 568 });
		await host.goto('/admin/library');
		const row = host.locator('[data-testid="manage-row"]', { hasText: 'prayer' });
		await row.locator('button.open').click();
		const sheet = host.locator('[data-testid="song-sheet"]');
		const message = sheet.getByRole('button', { name: "Delete, after tonight's turn" });
		await expect(message).toBeInViewport();
		await host.setViewportSize({ width: 390, height: 844 });
		await expect(message).toBeDisabled();
		await frame(host, testInfo, 'queued-sheet');

		const renamed = await host.request.patch(`/api/admin/library/${id}`, { data: { title: 'Prayer Renamed' } });
		expect(renamed.status()).toBe(200);
		await expect(tv.getByText('Prayer Renamed').first()).toBeVisible({ timeout: 5_000 });
	} finally {
		await worker.stop();
	}
});
