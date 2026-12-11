// A-11 Library (#2089) on the real endpoints: find, filter, Look for new files, the Lyrics reports inbox with Undo,
// the Library · Processing switch, paging, and who gets none of it. `A11_SHOTS=<dir>` writes the PR's frames.
import { test, expect } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';
import { setBigText } from '../../../parity/quality';
import { t } from '$lib/copy/en-admin';
import { toastSaying } from '../../world/toast';

const c = t.admin.library;
const shoot = async (page: Page, name: string) => {
	if (!process.env.A11_SHOTS) return;
	for (const [w, h] of [
		[390, 844],
		[1280, 800]
	] as const) {
		await page.setViewportSize({ width: w, height: h });
		await page.screenshot({ path: `${process.env.A11_SHOTS}/${name}-${w}.png`, fullPage: true });
	}
	await page.setViewportSize({ width: 390, height: 844 });
};
const rows = (page: Page) => page.locator('[data-region="library"] > li');

test('A-11-AT-01, AT-02, AT-03, AT-05, AT-07: find and filter in the URL, Needs a fix, Look for new files, and the switch to Processing', async ({
	world
}) => {
	const ana = await world.openPhone('Ana');
	await world.becomeHost(ana);
	const worker = await startFakeWorker(world);
	try {
		for (const track of ['caroline', 'bohemian']) await readySong(world, ana, track);
	} finally {
		await worker.stop();
	}
	// A third song that couldn't be made: a worker whose stems fail (the app's `cant` is a failed job).
	const failing = await startFakeWorker(world, { fail: 'stems', capabilities: ['fetch:ytdlp', 'stems', 'align'] });
	try {
		const reported = (await world.awaitDemoTrack('caroline')).id;
		const cant = (await world.awaitDemoTrack('prayer')).id;
		expect((await ana.request.post('/api/process', { data: { mediaId: cant } })).ok()).toBe(true);
		await expect
			.poll(
				async () => {
					await ana.goto('/admin/library');
					return (await ana.locator(`[data-song="${cant}"]`).textContent()) ?? '';
				},
				{ timeout: 60_000 }
			)
			.toContain(t.admin.songFix.state.cant);
		const bo = await world.openPhone('Bo');
		expect((await bo.request.post(`/api/songs/${reported}/lyrics-report`, { data: { kind: 'words' } })).status()).toBe(
			200
		);

		// The library is every indexed file (#5200): the folder's fourth reads Made when picked.
		await ana.goto('/admin/library');
		await expect(ana.getByText(c.sub(4))).toBeVisible();
		await expect(rows(ana)).toHaveCount(4);
		await expect(rows(ana).filter({ hasText: t.admin.songFix.state.prep })).toHaveCount(1);
		await expect(rows(ana).filter({ hasText: c.reports(1) })).toHaveCount(1);
		await shoot(ana, 'library');

		// Typing hides the dock and fills ?q= without a history entry per keystroke.
		const depth = await ana.evaluate(() => history.length);
		const find = ana.getByLabel(c.find);
		await find.pressSequentially('bohem', { delay: 30 });
		await expect(ana).toHaveURL(/\?q=bohem$/);
		await expect(rows(ana)).toHaveCount(1);
		await expect(rows(ana)).toContainText('bohemian');
		expect(await ana.evaluate(() => history.length)).toBe(depth);
		await expect(ana.locator('[data-region="admin-dock"]')).toBeHidden();
		await find.fill('zzz');
		await expect(ana.getByText(c.noMatch('zzz'))).toBeVisible();
		await find.fill('');
		await expect(rows(ana)).toHaveCount(4);

		// AT-03, Needs a fix: the song that couldn't be made and the one with an open report, not the fine one.
		await ana.getByRole('radio', { name: c.filter.problem }).click();
		await expect(ana).toHaveURL(/\?show=problem$/);
		await expect(rows(ana)).toHaveCount(2);
		expect((await rows(ana).evaluateAll((li) => li.map((e) => e.getAttribute('data-song')))).sort()).toEqual(
			[reported, cant].sort()
		);
		await ana.getByRole('radio', { name: c.filter.kept }).click();
		await expect(ana.getByText(c.noneFilter)).toBeVisible();
		await ana.reload();
		await expect(ana.getByRole('radio', { name: c.filter.kept })).toBeChecked();
		await ana.getByRole('radio', { name: c.filter.all }).click();

		// The row's words and Log open A-12 and A-24.
		const row = ana.locator(`[data-song="${reported}"]`);
		await expect(row.locator('a.tx')).toHaveAttribute('href', `/admin/library/${reported}`);
		await expect(row.getByRole('link', { name: c.log, exact: true })).toHaveAttribute(
			'href',
			`/admin/metrics/${reported}`
		);

		// AT-05: "Looking…" while the scan runs (held a moment here so it can be seen), then the toast.
		let release = () => {};
		const held = new Promise<void>((r) => (release = r));
		await ana.route('**/api/admin/library/rescan', async (route) => {
			await held;
			await route.continue();
		});
		await ana.getByRole('button', { name: c.rescan }).click();
		await expect(ana.getByRole('button', { name: c.rescanning })).toBeVisible();
		release();
		await expect(toastSaying(ana, c.rescanNone)).toBeVisible();
		await expect(ana.getByRole('button', { name: c.rescan })).toBeVisible();
		await ana.unroute('**/api/admin/library/rescan');

		// The phone's switch: Library is current, Processing is A-23.
		const sw = ana.getByRole('navigation', { name: t.admin.parts.songsSwitch.label });
		await expect(sw.getByRole('link', { name: t.admin.parts.songsSwitch.library })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await sw.getByRole('link', { name: t.admin.parts.songsSwitch.metrics }).click();
		await expect(ana).toHaveURL(/\/admin\/metrics$/);
		// A switch, not a step down: A-23 has no back link.
		await expect(ana.locator('a.back')).toHaveCount(0);
	} finally {
		await failing.stop();
	}
});

test('A-11-AT-04: Lyrics reports: newest first with who sent it; Not a problem, then Undo; the count follows', async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	try {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		for (const track of ['caroline', 'bohemian']) await readySong(world, ana, track);
		const bo = await world.openPhone('Bo');
		for (const [track, kind, note] of [
			['caroline', 'timing', 'Line 2 is late'],
			['bohemian', 'words', undefined]
		] as const) {
			const id = (await world.awaitDemoTrack(track)).id;
			expect((await bo.request.post(`/api/songs/${id}/lyrics-report`, { data: { kind, note } })).status()).toBe(200);
		}

		await ana.goto('/admin/library');
		await ana.getByRole('radio', { name: c.view.reports(2) }).click();
		await expect(ana).toHaveURL(/\/admin\/library\/reports$/);
		const reports = ana.locator('[data-region="reports"] > li');
		await expect(reports).toHaveCount(2);
		await expect(reports.first()).toContainText('The words are wrong');
		await expect(reports.nth(1)).toContainText('Line 2 is late');
		await expect(reports.first()).toContainText('Bo');
		await shoot(ana, 'reports');

		// The count follows in the view switch, the wide nav's Library badge and the phone's Songs tab dot.
		const sh = t.admin.shell;
		const badge = ana.getByRole('navigation', { name: sh.navLabel }).getByRole('link', { name: /^Library/ });
		const songsTab = ana.getByRole('navigation', { name: sh.tabsLabel }).getByRole('link', { name: /^Songs/ });
		const counted = async (n: number) => {
			if (n) await expect(ana.getByRole('radio', { name: c.view.reports(n) })).toBeVisible();
			await ana.setViewportSize({ width: 1280, height: 800 });
			if (n) await expect(badge).toContainText(sh.badge.reports(n));
			else await expect(badge).not.toContainText(/\d+ reports?/);
			await ana.setViewportSize({ width: 390, height: 844 });
			if (n) await expect(songsTab).toContainText(sh.dot.reports);
			else await expect(songsTab).not.toContainText(sh.dot.reports);
		};
		await counted(2);

		await reports.first().getByRole('button', { name: c.report.dismiss }).click();
		await expect(reports).toHaveCount(1);
		await expect(ana.getByRole('radio', { name: c.view.reports(1) })).toBeVisible();
		await ana.getByRole('button', { name: c.undo }).click();
		await expect(reports).toHaveCount(2);
		await counted(2);

		for (const left of [1, 0]) {
			await reports.first().getByRole('button', { name: c.report.dismiss }).click();
			await expect(reports).toHaveCount(left);
			if (left) await counted(left);
		}
		await expect(ana.getByText(c.reportsNone)).toBeVisible();
		await counted(0);
	} finally {
		await worker.stop();
	}
});

test.describe('a big library', () => {
	// No demo folder: its files are listed too (#5200), and these count the 120 made songs.
	test.use({ madeSongs: [120, { scope: 'test' }], demoLibrary: [[], { scope: 'test' }] });

	test('A-11-AT-09: pages 50 at a time: Show more to 100, then 120 and no Show more', async ({ world }) => {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await ana.goto('/admin/library');
		await expect(ana.getByText(c.sub(120))).toBeVisible();
		await expect(rows(ana)).toHaveCount(50);
		await ana.getByRole('button', { name: c.more }).click();
		await expect(rows(ana)).toHaveCount(100);
		await ana.getByRole('button', { name: c.more }).click();
		await expect(rows(ana)).toHaveCount(120);
		await expect(ana.getByRole('button', { name: c.more })).toHaveCount(0);
	});

	test('#4946: a song joining the queue reads the list again without dropping the pages Show more added', async ({
		world
	}) => {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await ana.goto('/admin/library');
		await ana.getByRole('button', { name: c.more }).click();
		await expect(rows(ana)).toHaveCount(100);
		// The first row's Re-make waits in the queue (no worker), so the list is read again from page one.
		const id = (await ana.locator('[data-song]').first().getAttribute('data-song'))!;
		const pageOne = ana.waitForResponse((r) => /\/api\/admin\/library(\?(?!.*cursor=)[^/]*)?$/.test(r.url()));
		const remade = await ana.request.post(`/api/admin/library/${id}/remake`, { data: { what: 'sound' } });
		expect(remade.ok()).toBe(true);
		await (await pageOne).finished();
		// A frame or two for that answer to be drawn; a retrying assertion would pass before it.
		await ana.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		expect(await rows(ana).count()).toBe(100);
		await expect(ana.getByRole('button', { name: c.more })).toBeVisible();
	});
});

test('A-11-AT-06: a song that couldn’t be made reads so, with no made-with line', async ({ world }) => {
	// The app's `cant` is a failed job in the DB, so a worker whose stems fail makes one (`?at=late` is the
	// prototype's moment; the parity seed restores sidecars and has no failed jobs).
	const worker = await startFakeWorker(world, { fail: 'stems', capabilities: ['fetch:ytdlp', 'stems', 'align'] });
	try {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		const track = await world.awaitDemoTrack('caroline');
		expect((await ana.request.post('/api/process', { data: { mediaId: track.id } })).ok()).toBe(true);
		const row = ana.locator(`[data-song="${track.id}"]`);
		await expect
			.poll(
				async () => {
					await ana.goto('/admin/library');
					return (await row.textContent()) ?? '';
				},
				{ timeout: 60_000 }
			)
			.toContain(t.admin.songFix.state.cant);
		await expect(row).not.toContainText('Stems:');
		await expect(row).not.toContainText(t.admin.songFix.madeWith.unknown);
		await expect(row).not.toContainText('see its log');
	} finally {
		await worker.stop();
	}
});

test('A-11-AT-08: the first row’s link to A-12 is in view at 390 and within one screen of scroll at 320 at 130 %', async ({
	world,
	browser
}) => {
	const worker = await startFakeWorker(world);
	const ana = await world.openPhone('Ana');
	await world.becomeHost(ana);
	try {
		await readySong(world, ana, 'caroline');
	} finally {
		await worker.stop();
	}
	const fixOf = async (viewport: { width: number; height: number }, big: boolean) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL, viewport })).newPage();
		await world.becomeHost(page);
		await page.goto('/admin/library');
		if (big) await setBigText(page, true);
		const fix = rows(page).first().locator('a.tx');
		await expect(fix).toBeVisible();
		return (await fix.boundingBox())!;
	};
	const phone = await fixOf({ width: 390, height: 844 }, false);
	expect(phone.y + phone.height).toBeLessThanOrEqual(844);
	const small = await fixOf({ width: 320, height: 640 }, true);
	expect(small.y + small.height).toBeLessThanOrEqual(2 * 640);
});

test("A-11: the room's host who isn't the admin, and a guest, get neither page nor its routes", async ({ world }) => {
	const cy = await world.openPhone('Cy');
	expect((await cy.request.post('/api/room/host')).status()).toBe(200);
	const bo = await world.openPhone('Bo');
	for (const phone of [cy, bo]) {
		for (const path of ['/admin/library', '/admin/library/reports']) {
			await phone.goto(path);
			await expect(phone).not.toHaveURL(new RegExp(`${path}$`));
		}
		for (const res of [
			await phone.request.get('/api/admin/library'),
			await phone.request.get('/api/admin/library/reports'),
			await phone.request.post('/api/admin/library/reports/x/close', { data: { reason: 'not-a-problem' } }),
			await phone.request.post('/api/admin/library/rescan')
		])
			expect([401, 403]).toContain(res.status());
	}
});

test('#4895: A-11 rows follow the queue (§7): a song queued and then made flips with no reload', async ({ world }) => {
	const ana = await world.openPhone('Ana');
	await world.becomeHost(ana);
	const id = (await world.awaitDemoTrack('caroline')).id;
	await ana.goto('/admin/library');
	// The unmade demo track is already a row, made when picked (#5009); the queue flips its state in place.
	const row = ana.locator(`[data-song="${id}"]`);
	const s = t.admin.songFix.state;
	// On hold until a worker connects, then Waiting or Being made.
	const queued = new RegExp(`${s.held}|${s.waiting}|${s.making}`);
	await expect(row).toContainText(s.prep);
	expect((await ana.request.post('/api/process', { data: { mediaId: id } })).ok()).toBe(true);
	await expect(row).toContainText(queued, { timeout: 15_000 });
	const worker = await startFakeWorker(world);
	try {
		await expect(row).not.toContainText(queued, { timeout: 60_000 });
	} finally {
		await worker.stop();
	}
});
