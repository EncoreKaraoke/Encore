// A-11's seed (#2893), Same song?: two copies of one song pair up on /admin/library; the admin keeps one and merges,
// or says they're different, which is remembered. The old shelf's flow (same-song.spec.ts) on the admin's page.
// `A11_SHOTS=<dir>` writes the frames at 390.
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';
import type { Media } from '$lib/contract';

// The demo's sweet-caroline.wav again, under a karaoke video's name: the same song, the same length.
test.use({
	demoLibrary: [
		[...DEMO_LIBRARY, { file: 'Sweet Caroline [Karaoke].wav', seconds: 8, hz: [246.94, 311.13, 369.99] }],
		{ scope: 'test' }
	]
});

const ids = async (page: Page) =>
	((await page.request.get('/api/library').then((r) => r.json())) as { library: Media[] }).library.map((m) => m.id);
const shoot = (page: Page, name: string) =>
	process.env.A11_SHOTS ? page.screenshot({ path: `${process.env.A11_SHOTS}/${name}.png`, fullPage: true }) : null;

/** Both copies ready, and the admin on /admin/library. */
async function stage(world: World) {
	const worker = await startFakeWorker(world);
	const admin = await world.openPhone('Ana');
	await world.becomeHost(admin);
	await readySong(world, admin, 'caroline');
	await readySong(world, admin, 'Karaoke');
	const keepId = (await world.awaitDemoTrack('caroline')).id;
	const dropId = (await world.awaitDemoTrack('Karaoke')).id;
	await admin.setViewportSize({ width: 390, height: 844 });
	await admin.goto('/admin/library');
	await expect(admin.locator('[data-testid="manage-row"]')).toHaveCount(2);
	return { worker, admin, keepId, dropId };
}

test('Same song?: the admin keeps one copy and merges; the other leaves the library', async ({ world }) => {
	test.setTimeout(150_000);
	const { worker, admin, keepId, dropId } = await stage(world);
	try {
		const toggle = admin.getByRole('button', { name: /Same song\?/ });
		await expect(toggle).toContainText('1');
		await toggle.click();
		const pair = admin.locator('[data-testid="same-pair"]');
		await expect(pair).toHaveCount(1);
		const merge = pair.locator('[data-testid="same-merge"]');
		await expect(merge).toBeDisabled();
		await pair
			.locator('[data-testid="same-keep"]', { hasText: /caroline/i })
			.filter({ hasNotText: 'Karaoke' })
			.click();
		await expect(merge).toBeEnabled();
		await shoot(admin, 'same-song');
		const answer = admin.waitForResponse((r) => r.url().endsWith('/api/admin/library/merge'));
		await merge.click();
		expect((await answer).status()).toBe(200);
		await expect(toggle).toHaveCount(0);
		await expect(admin.locator('[data-testid="manage-row"]')).toHaveCount(1);
		const left = await ids(admin);
		expect(left).toContain(keepId);
		expect(left).not.toContain(dropId);
	} finally {
		await worker.stop();
	}
});

test("Same song?: They're different keeps both, and the pair stays gone after a reload", async ({ world }) => {
	test.setTimeout(150_000);
	const { worker, admin, keepId, dropId } = await stage(world);
	try {
		await admin.getByRole('button', { name: /Same song\?/ }).click();
		await admin.getByRole('button', { name: "They're different" }).click();
		await expect(admin.getByRole('button', { name: /Same song\?/ })).toHaveCount(0);
		await admin.reload();
		await expect(admin.locator('[data-testid="manage-row"]')).toHaveCount(2);
		await expect(admin.getByRole('button', { name: /Same song\?/ })).toHaveCount(0);
		expect(await ids(admin)).toEqual(expect.arrayContaining([keepId, dropId]));
	} finally {
		await worker.stop();
	}
});
