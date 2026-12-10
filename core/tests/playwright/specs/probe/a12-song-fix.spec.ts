// A-12 Song fix (#2090): a guest's report is a banner; Make it again, Rename with Undo, Keep, the log and Delete with
// Undo, on the real endpoints with the fake worker. `A12_SHOTS=<dir>` writes the PR's frames.
import { test, expect } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';
import type { Media } from '$lib/contract';
import { t } from '$lib/copy/en-admin';
import { toast, toastSaying } from '../../world/toast';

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
		await expect(toast(ana)).toContainText(f.remake.queued);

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
		await expect(toastSaying(ana, f.del.done(before))).toBeVisible();
		await expect(ana.locator(`[data-song="${id}"]`)).toHaveCount(0);
		expect(await ids(ana)).not.toContain(id);
		expect(await ids(bo)).not.toContain(id);
		await ana.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => ids(ana)).toContain(id);
		expect(await ids(bo)).toContain(id);
		// A-11 §11 (#4864): the list reads itself again and the row is back, with no reload or focus.
		await expect(ana.locator(`[data-song="${id}"]`)).toHaveCount(1);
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
	// §5 Not found: S-03 in the pane, with no button of its own; the page's ‹ Library is the way back (DL-BLD-91).
	await ana.goto('/admin/library/nope');
	await shoot(ana, 'song-fix-gone');
	await expect(ana.getByRole('link', { name: /Back to the Library/i })).toHaveCount(0);
});

test('A-12 §5 Offline (#4864): every write is off with the reason, nothing is sent', async ({ world }) => {
	const worker = await startFakeWorker(world);
	const ana = await world.openPhone('Ana');
	await world.becomeHost(ana);
	await readySong(world, ana, 'caroline');
	await worker.stop();
	const id = (await world.awaitDemoTrack('caroline')).id;
	await ana.goto(`/admin/library/${id}`);
	await ana.getByRole('button', { name: f.timing.earlier }).click();
	const sent: string[] = [];
	ana.on('request', (r) => {
		if (r.method() !== 'GET' && r.url().includes('/api/admin/')) sent.push(`${r.method()} ${r.url()}`);
	});
	await ana.context().setOffline(true);
	// The banner's title is also each control's reason ("Reconnecting…", #4882), so wait on a control, not the text.
	await expect(ana.getByRole('button', { name: new RegExp(f.song.rename) })).toBeDisabled({ timeout: 10_000 });
	const writes = [
		ana.getByRole('button', { name: new RegExp(f.remake.sound) }),
		ana.getByRole('button', { name: new RegExp(f.remake.lyrics) }),
		ana.getByRole('button', { name: new RegExp(f.song.rename) }),
		ana.getByRole('switch', { name: new RegExp(f.song.keep) }),
		ana.getByRole('button', { name: new RegExp(f.song.delete) }),
		ana.getByRole('button', { name: f.save })
	];
	// Keep's own hint comes first in its description (#5010); every write ends on the reason.
	const why = new RegExp(`${t.admin.conn.disabled.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
	for (const w of writes) {
		await expect(w).toBeDisabled();
		await expect(w).toHaveAccessibleDescription(why);
	}
	await shoot(ana, 'song-fix-offline');
	for (const w of writes) await w.click({ force: true });
	expect(sent).toEqual([]);
	await ana.context().setOffline(false);
});

test('A-12-AT-9 (#4864): a stale save says someone else changed the lyrics, and Reload reads theirs', async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	try {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await readySong(world, ana, 'caroline');
		const id = (await world.awaitDemoTrack('caroline')).id;
		await ana.goto(`/admin/library/${id}`);
		const first = ana.getByLabel(f.words.line(1), { exact: true });
		await first.fill('Mine');
		// Another admin saves a line first, at the rev this page opened on; its re-time runs on the fake worker.
		const read = async () =>
			(
				(await (await ana.request.get(`/api/admin/library/${id}`)).json()) as {
					data: { lyrics: { rev: number; lines: { index: number; text: string }[] } };
				}
			).data.lyrics;
		const before = await read();
		const other = await ana.request.put(`/api/admin/library/${id}/lyrics`, {
			data: { rev: before.rev, lines: [{ index: before.lines[0]!.index, text: 'Theirs' }] }
		});
		expect(other.status(), await other.text()).toBe(200);
		const save = ana.getByRole('button', { name: f.save });
		await expect(save).toBeEnabled({ timeout: 30_000 });
		await save.click();
		const alert = ana.getByRole('alert').filter({ hasText: f.stale });
		await expect(alert).toBeVisible();
		await shoot(ana, 'song-fix-stale');
		await ana.getByRole('button', { name: f.reload }).click();
		await expect(alert).toHaveCount(0);
		await expect(first).toHaveValue('Theirs');
	} finally {
		await worker.stop();
	}
});

test('#4895: a song in its delete window is S-03 on A-12, and a refused Undo says Couldn’t undo', async ({ world }) => {
	const worker = await startFakeWorker(world);
	const ana = await world.openPhone('Ana');
	await world.becomeHost(ana);
	await readySong(world, ana, 'caroline');
	await worker.stop();
	const id = (await world.awaitDemoTrack('caroline')).id;
	await ana.goto(`/admin/library/${id}`);
	await ana.getByRole('button', { name: new RegExp(f.song.delete) }).click();
	await ana.getByRole('button', { name: f.del.yes }).click();
	await expect(ana).toHaveURL(/\/admin\/library$/);
	await ana.route('**/restore', (route) =>
		route.fulfill({ status: 410, json: { ok: false, code: 'undo_expired', retryable: false } })
	);
	await ana.getByRole('button', { name: 'Undo' }).click();
	await expect(toastSaying(ana, t.admin.common.undoFailed)).toBeVisible();
	// The audit read still knows it during the window; the admin detail is its 404.
	await ana.goto(`/admin/library/${id}`);
	await expect(ana.getByText(f.gone)).toBeVisible();
	await expect(ana.getByRole('link', { name: f.back, exact: true })).toBeVisible();
	// §5: titled "Song fix" as for an unknown song, never the deleted song's own title (#5074).
	await expect(ana.getByRole('heading', { name: f.title, exact: true })).toBeVisible();
	await expect(ana.getByRole('heading', { name: /Caroline/i })).toHaveCount(0);
});

test('#4947: Fix the words’ Show all keeps every line, past the server’s first 200', async ({ world }) => {
	const worker = await startFakeWorker(world);
	const ana = await world.openPhone('Ana');
	await world.becomeHost(ana);
	await readySong(world, ana, 'caroline');
	await worker.stop();
	const id = (await world.awaitDemoTrack('caroline')).id;
	// A 260-line song from Caroline's own first line: the detail sends 200 of them unless asked for all.
	const LONG = 260;
	await ana.route(new RegExp(`/api/admin/library/${id}(\\?lines=all)?$`), async (route) => {
		const res = await route.fetch();
		const body = (await res.json()) as {
			data: { lyrics: { lineCount: number; lines: Record<string, unknown>[] } };
		};
		const one = body.data.lyrics.lines[0]!;
		const full = Array.from({ length: LONG }, (_, i) => ({ ...one, index: i, text: `Line ${i + 1}` }));
		const all = route.request().url().endsWith('?lines=all');
		body.data.lyrics = { ...body.data.lyrics, lineCount: LONG, lines: all ? full : full.slice(0, 200) };
		await route.fulfill({ response: res, json: body });
	});
	await ana.goto(`/admin/library/${id}`);
	await ana.getByRole('button', { name: f.words.showAll(LONG) }).click();
	await expect(ana.getByLabel(f.words.line(LONG), { exact: true })).toHaveValue(`Line ${LONG}`);
	await expect(ana.getByRole('button', { name: f.words.showAll(LONG) })).toHaveCount(0);
});
