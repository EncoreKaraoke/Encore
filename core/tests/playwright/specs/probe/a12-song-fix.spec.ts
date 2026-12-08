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

const using = (page: Page) => page.locator('#sf-using option');

test('A-12-AT-03, AT-04, AT-05: report banner, re-make on online workers only, rename with Undo, keep, log, and delete with Undo', async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	const ana = await world.openPhone('Ana');
	await world.becomeHost(ana);
	await readySong(world, ana, 'caroline');
	const id = (await world.awaitDemoTrack('caroline')).id;
	try {
		const bo = await world.openPhone('Bo');
		const filed = await bo.request.post(`/api/songs/${id}/lyrics-report`, {
			data: { kind: 'timing', note: 'Line 2 is late', line: 'Sweet Caroline' }
		});
		expect(filed.status()).toBe(200);

		for (const [name, size] of [
			['390', { width: 390, height: 844 }],
			['1280', { width: 1280, height: 800 }]
		] as const) {
			await ana.setViewportSize(size);
			await ana.goto(`/admin/library/${id}`);
			await expect(ana.getByText(f.report.title('Bo', 'The words come early or late'))).toBeVisible();
			// #3632: the line Bo was on leads the banner's line.
			await expect(ana.getByText(/^At "Sweet Caroline"\. Line 2 is late /)).toBeVisible();
			await expect(ana.getByText(f.state.ready, { exact: true })).toBeVisible();
			await expect(ana.getByText(/\s· \S.* on \S|Made before the job log/)).toBeVisible();
			await shoot(ana, `song-fix-${name}`);
		}
		const h1 = ana.getByRole('heading', { level: 1 });
		const before = (await h1.textContent())!.trim();

		// AT-05, Make it again: Using is the default, the best, and each worker that is online now.
		await expect(using(ana)).toHaveText(['Default profile', 'Best available', /'s own settings$/]);
		// Queued, behind the songs people picked or held for a worker.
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

		// AT-03, Delete: the confirm's own words, A-11 without it, and Undo brings it back. A guest's phone can't
		// pick it during the window (D-03) and can again after Undo.
		await ana.getByRole('button', { name: new RegExp(f.song.delete) }).click();
		await expect(ana.getByText(f.del.body)).toBeVisible();
		await ana.getByRole('button', { name: f.del.yes }).click();
		await expect(ana).toHaveURL(/\/admin\/library$/);
		await expect(ana.getByText(f.del.done(before))).toBeVisible();
		await expect(ana.locator(`[data-song="${id}"]`)).toHaveCount(0);
		expect(await ids(ana)).not.toContain(id);
		expect(await ids(bo)).not.toContain(id);
		await ana.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => ids(ana)).toContain(id);
		expect(await ids(bo)).toContain(id);
	} finally {
		await worker.stop();
	}

	// AT-05, no worker online (the prototype's `?state=first`): Using has no worker left, and both re-make rows are
	// off and say why.
	await ana.goto(`/admin/library/${id}`);
	await expect(using(ana)).toHaveText(['Default profile']);
	await expect(ana.getByText(f.remake.noWorker)).toHaveCount(2);
	for (const row of [f.remake.sound, f.remake.lyrics])
		await expect(ana.getByRole('button', { name: new RegExp(row) })).toBeDisabled();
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
