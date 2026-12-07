// A-12 Song fix (#2090): a guest's report is a banner; Make it again, Rename with Undo, Keep, the log and Delete with
// Undo, on the real endpoints with the fake worker. `A12_SHOTS=<dir>` writes the PR's frames.
import { test, expect } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';
import type { Media } from '$lib/contract';
import { t } from '$lib/copy/en-admin';

const f = t.admin.songFix;
const ids = async (page: Page) =>
	((await page.request.get('/api/library').then((r) => r.json())) as { library: Media[] }).library.map((m) => m.id);
const shoot = (page: Page, name: string) =>
	process.env.A12_SHOTS ? page.screenshot({ path: `${process.env.A12_SHOTS}/${name}.png`, fullPage: true }) : null;

test('A-12: report banner, re-make, rename with Undo, keep, log, and delete with Undo', async ({ world }) => {
	const worker = await startFakeWorker(world);
	const ana = await world.openPhone('Ana');
	await world.becomeHost(ana);
	await readySong(world, ana, 'caroline');
	const id = (await world.awaitDemoTrack('caroline')).id;
	try {
		const bo = await world.openPhone('Bo');
		const filed = await bo.request.post(`/api/songs/${id}/lyrics-report`, {
			data: { kind: 'timing', note: 'Line 2 is late' }
		});
		expect(filed.status()).toBe(200);

		for (const [name, size] of [
			['390', { width: 390, height: 844 }],
			['1280', { width: 1280, height: 800 }]
		] as const) {
			await ana.setViewportSize(size);
			await ana.goto(`/admin/library/${id}`);
			await expect(ana.getByText(f.report.title('Bo', 'The words come early or late'))).toBeVisible();
			await expect(ana.getByText(/Line 2 is late/)).toBeVisible();
			await expect(ana.getByText(f.state.ready, { exact: true })).toBeVisible();
			await expect(ana.getByText(/ · Stems: |Made before the job log/)).toBeVisible();
			await shoot(ana, `song-fix-${name}`);
		}
		const h1 = ana.getByRole('heading', { level: 1 });
		const before = (await h1.textContent())!.trim();

		// Make it again: queued, behind the songs people picked or held for a worker.
		await ana.getByRole('button', { name: new RegExp(f.remake.sound) }).click();
		await expect(ana.getByText(/Re-make queued/)).toBeVisible();

		// Rename with Undo.
		await ana.getByRole('button', { name: new RegExp(f.song.rename) }).click();
		await ana.getByLabel(f.renameSheet.label).fill('Caroline, live');
		await ana.getByRole('button', { name: f.renameSheet.save, exact: true }).click();
		await expect(h1).toHaveText('Caroline, live');
		await ana.getByRole('button', { name: 'Undo' }).click();
		await expect(h1).toHaveText(before);

		// Keep, then off again (a kept song can't be deleted).
		const keep = ana.getByRole('switch', { name: new RegExp(f.song.keep) });
		await keep.click();
		await expect(keep).toBeChecked();
		await keep.click();
		await expect(keep).not.toBeChecked();

		await expect(ana.getByRole('link', { name: new RegExp(f.song.log) })).toHaveAttribute(
			'href',
			`/admin/metrics/${id}`
		);

		// Delete: the confirm's own words, A-11 without it, and Undo brings it back.
		await ana.getByRole('button', { name: new RegExp(f.song.delete) }).click();
		await expect(ana.getByText(f.del.body)).toBeVisible();
		await ana.getByRole('button', { name: f.del.yes }).click();
		await expect(ana).toHaveURL(/\/admin\/library$/);
		await expect(ana.getByText(f.del.done(before))).toBeVisible();
		expect(await ids(ana)).not.toContain(id);
		await ana.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => ids(ana)).toContain(id);
	} finally {
		await worker.stop();
	}

	// No worker online: both re-make rows say why they can't run.
	await ana.goto(`/admin/library/${id}`);
	await expect(ana.getByText(f.remake.noWorker)).toHaveCount(2);
});

test('A-12: an unknown song says it is gone and goes back to the Library', async ({ world }) => {
	const ana = await world.openPhone('Ana');
	await world.becomeHost(ana);
	await ana.goto('/admin/library/nope');
	await expect(ana.getByText(f.gone)).toBeVisible();
	await expect(ana.getByRole('heading', { name: f.title })).toBeVisible();
	await ana.getByRole('link', { name: f.back, exact: true }).click();
	await expect(ana).toHaveURL(/\/admin\/library$/);
});
