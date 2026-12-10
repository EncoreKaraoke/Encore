// A-12's lyrics fix (#2822, #2090): /admin/library/[mediaId]'s Which lyrics, Timing and Fix the words, one Save,
// admin only, reached from A-11's song sheet. Real endpoints and a fake worker; a line edit's re-time is the worker's.
import { test, expect } from '../../world/fixtures';
import { t } from '$lib/copy/en-admin';
import { toastSaying } from '../../world/toast';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { readySong } from '../../world/actors';
import type { Page } from '@playwright/test';
import { setBigText } from '../../../parity/quality';
import { TEST_HOST_KEY } from '../../world/core';

const LONG = { file: 'long-take.wav', seconds: 36, hz: [196, 246.94] };
test.use({ demoLibrary: [[...DEMO_LIBRARY, LONG], { scope: 'test' }] });

/** `A12_SHOTS=<dir>` writes the PR's frames: the page at 390 and 320. */
async function shoot(page: Page, name: string): Promise<void> {
	const dir = process.env.A12_SHOTS;
	if (!dir) return;
	for (const width of [390, 320]) {
		await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
		await page.screenshot({ path: `${dir}/${name}-${width}.png`, fullPage: true, animations: 'disabled' });
	}
	await page.setViewportSize({ width: 390, height: 844 });
}

const f = t.admin.songFix;
const audit = async (page: Page, id: string) =>
	((await (await page.request.get(`/api/audit/${id}`)).json()) as { media?: Record<string, unknown> }).media ?? {};

test('A-12: the admin opens a song from the library, fixes a line and the timing, saves once, and undoes', async ({
	world
}) => {
	const worker = await startFakeWorker(world, { seconds: 36 });
	try {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await readySong(world, ana, 'long');
		const track = await world.awaitDemoTrack('long');

		// From A-11: the song's row opens its A-12 page.
		await ana.goto('/admin/library');
		await ana.locator(`[data-song="${track.id}"] a.tx`).click();
		await expect(ana).toHaveURL(new RegExp(`/admin/library/${track.id}$`));
		await expect(ana.getByRole('heading', { level: 1, name: track.title })).toBeVisible();
		await expect(ana.getByRole('heading', { name: f.timing.title })).toBeVisible();
		const save = ana.getByRole('button', { name: f.save });
		await expect(save).toBeDisabled();
		// Lean P3: the reason is a toast on a tap, not a line beside it.
		await expect(ana.getByText(f.changeToSave)).toBeHidden();
		await save.click({ force: true });
		await expect(ana.locator('[data-sonner-toast]').filter({ hasText: f.changeToSave })).toBeVisible();
		await shoot(ana, 'a12-auto');

		// One draft: a line and two taps later, then Discard puts both back.
		const line1 = ana.getByLabel(f.words.line(1), { exact: true });
		const was = await line1.inputValue();
		await line1.fill('one line');
		const later = ana.getByRole('button', { name: f.timing.later });
		await later.click();
		await later.click();
		await expect(ana.getByText(f.timing.value(2))).toBeVisible();
		await ana.getByRole('button', { name: f.discard }).click();
		await expect(line1).toHaveValue(was);
		await expect(ana.getByText(f.timing.value(0))).toBeVisible();

		// Save sends both in one PUT: the offset lands, and the worker re-times the changed words.
		await line1.fill('one line');
		await later.click();
		await save.click();
		await expect(toastSaying(ana, f.saved)).toBeVisible();
		await expect.poll(async () => (await audit(ana, track.id)).lyricsOffsetMs).toBe(100);
		await expect
			.poll(async () => String((await audit(ana, track.id)).lyricsRef ?? ''), { timeout: 20_000 })
			.toContain('-edit-r');
		await shoot(ana, 'a12-fixed');

		// Undo puts back what the save replaced.
		await ana.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(async () => (await audit(ana, track.id)).lyricsOffsetMs ?? 0).toBe(0);
	} finally {
		await worker.stop();
	}
});

test('A-12-AT-01: a reported song: edit Line 2, Save, "Saving…", the toast; the report closes with it; Undo puts the line back', async ({
	world
}) => {
	const worker = await startFakeWorker(world, { seconds: 36 });
	try {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await readySong(world, ana, 'long');
		const track = await world.awaitDemoTrack('long');
		const bo = await world.openPhone('Bo');
		const filed = await bo.request.post(`/api/songs/${track.id}/lyrics-report`, { data: { kind: 'words' } });
		expect(filed.status()).toBe(200);

		await ana.goto(`/admin/library/${track.id}`);
		const banner = ana.getByText(/^Bo reported: /);
		await expect(banner).toBeVisible();
		const line2 = ana.getByLabel(f.words.line(2), { exact: true });
		const was = await line2.inputValue();
		const save = ana.getByRole('button', { name: f.save });
		await expect(save).toBeDisabled();
		await line2.fill('the fixed second line');
		await expect(save).toBeEnabled();

		// The PUT is held a moment so "Saving…" can be seen.
		let release = () => {};
		const held = new Promise<void>((r) => (release = r));
		await ana.route('**/lyrics', async (route) => {
			if (route.request().method() === 'PUT') await held;
			await route.continue();
		});
		await save.click();
		await expect(ana.getByRole('button', { name: f.saving })).toBeVisible();
		release();
		await expect(toastSaying(ana, f.saved)).toBeVisible();
		await ana.unroute('**/lyrics');

		// D-46: the words' fix closes the report, so the banner goes and A-11 Reports no longer lists it.
		await expect(banner).toHaveCount(0);
		const reports = await ana.context().newPage();
		await reports.goto('/admin/library/reports');
		await expect(reports.getByText(t.admin.library.reportsNone)).toBeVisible();
		await expect(reports.locator('[data-region="reports"] > li')).toHaveCount(0);
		await reports.close();

		await ana.getByRole('button', { name: 'Undo' }).click();
		await expect(line2).toHaveValue(was);
	} finally {
		await worker.stop();
	}
});

test('A-12-AT-07, AT-08, AT-09: a focused line hides the dock and keeps Save in view, at 390 and at 320 at 130 %; a stale save says reload', async ({
	world,
	browser
}) => {
	const worker = await startFakeWorker(world, { seconds: 36 });
	try {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await readySong(world, ana, 'long');
		const track = await world.awaitDemoTrack('long');
		const open = async (viewport: { width: number; height: number }, big: boolean) => {
			const page = await (await browser.newContext({ baseURL: world.baseURL, viewport })).newPage();
			await world.becomeHost(page);
			await page.goto(`/admin/library/${track.id}`);
			if (big) await setBigText(page, true);
			const line1 = page.getByLabel(f.words.line(1), { exact: true });
			await line1.focus();
			await line1.fill('one line');
			const save = page.getByRole('button', { name: f.save });
			await expect(save).toBeEnabled();
			const box = (await save.boundingBox())!;
			const seen = await page.evaluate(() => window.visualViewport!.height);
			expect(box.y + box.height).toBeLessThanOrEqual(seen);
			return page;
		};
		const phone = await open({ width: 390, height: 844 }, false);
		await expect(phone.locator('[data-region="admin-dock"]')).toBeHidden();
		await open({ width: 320, height: 640 }, true);

		// AT-09: the server says this draft is stale. Answered here: a real second save reaches the page live and resets the draft first.
		await phone.route('**/lyrics', (route) =>
			route.request().method() === 'PUT'
				? route.fulfill({
						status: 409,
						json: { ok: false, code: 'stale', retryable: false, detail: { reason: 'stale', message: 'x' } }
					})
				: route.continue()
		);
		// Tapped straight from the focused line: the dock waits for the tap to end, so Save doesn't move under it.
		await expect(phone.getByLabel(f.words.line(1), { exact: true })).toBeFocused();
		await phone.getByRole('button', { name: f.save }).click();
		const stale = phone.getByRole('alert').filter({ hasText: f.stale });
		await expect(stale).toBeVisible();
		await expect(phone.getByRole('button', { name: f.reload })).toBeVisible();
		await expect(phone.locator('[data-region="admin-dock"]')).toBeVisible();
	} finally {
		await worker.stop();
	}
});

test('#4608: Tab down the lines at 1280 × 800 and 390 × 844, and each focused line stays fully above the stuck Save row', async ({
	world,
	browser
}) => {
	const worker = await startFakeWorker(world, { seconds: 36 });
	try {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await readySong(world, ana, 'long');
		const track = await world.awaitDemoTrack('long');
		for (const viewport of [
			{ width: 1280, height: 800 },
			{ width: 390, height: 844 }
		]) {
			const page = await (await browser.newContext({ baseURL: world.baseURL, viewport })).newPage();
			await world.becomeHost(page);
			await page.goto(`/admin/library/${track.id}`);
			await page.getByLabel(f.words.line(1), { exact: true }).focus();
			const row = page.locator('[data-part="save-row"]');
			const lines = await page.locator('[data-part="words"] input').count();
			expect(lines).toBeGreaterThan(5);
			for (let n = 2; n <= lines; n++) {
				await page.keyboard.press('Tab');
				const line = page.getByLabel(f.words.line(n), { exact: true });
				await expect(line).toBeFocused();
				const [field, bar] = [(await line.boundingBox())!, (await row.boundingBox())!];
				expect(field.y + field.height, `${viewport.width}: Line ${n}`).toBeLessThanOrEqual(bar.y);
			}
			await page.context().close();
		}
	} finally {
		await worker.stop();
	}
});

test('A-12-AT-02: leaving with an unsaved line asks first; Cancel stays, Leave goes and drops the draft', async ({
	world
}) => {
	const worker = await startFakeWorker(world, { seconds: 36 });
	try {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await readySong(world, ana, 'long');
		const track = await world.awaitDemoTrack('long');
		// Opened from the library, so Back is the app's own.
		await ana.goto('/admin/library');
		await ana.locator(`[data-song="${track.id}"] a.tx`).click();
		await expect(ana).toHaveURL(new RegExp(`/admin/library/${track.id}$`));
		const line1 = ana.getByLabel(f.words.line(1), { exact: true });
		const was = await line1.inputValue();
		const ask = ana.getByRole('alertdialog', { name: f.leave.title });

		// The back link: Cancel keeps the page and the line.
		await line1.fill('not saved');
		await ana.locator('a.back').click();
		await expect(ask).toContainText(f.leave.body);
		await shoot(ana, 'a12-leave');
		await ask.getByRole('button', { name: 'Cancel' }).click();
		await expect(ask).toBeHidden();
		await expect(ana).toHaveURL(new RegExp(`/admin/library/${track.id}$`));
		await expect(line1).toHaveValue('not saved');

		// Back asks too; Leave goes where Back was going.
		await ana.evaluate(() => history.back());
		await ask.getByRole('button', { name: f.leave.yes }).click();
		await expect(ana).toHaveURL(/\/admin\/library$/);

		// Left on purpose: the draft doesn't come back.
		await ana.goto(`/admin/library/${track.id}`);
		await expect(line1).toHaveValue(was);
		await expect(ana.getByText(t.admin.common.draftRestored)).toHaveCount(0);

		// A clean page leaves without asking; a reload or a closed tab with a draft gets the browser's question.
		await ana.locator('a.back').click();
		await expect(ana).toHaveURL(/\/admin\/library$/);
		await ana.goto(`/admin/library/${track.id}`);
		await line1.fill('not saved');
		const asked = ana.waitForEvent('dialog');
		await ana.close({ runBeforeUnload: true });
		const dialog = await asked;
		expect(dialog.type()).toBe('beforeunload');
		await dialog.accept();
	} finally {
		await worker.stop();
	}
});

test('A-12-AT-06, ADM-SH-13: an unsaved line survives a lost session and comes back after sign-in', async ({
	world,
	browser
}) => {
	const worker = await startFakeWorker(world, { seconds: 36 });
	try {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await readySong(world, ana, 'long');
		const track = await world.awaitDemoTrack('long');
		const here = `/admin/library/${track.id}`;
		const line1 = ana.getByLabel(f.words.line(1), { exact: true });
		// "Sign out everywhere" from another browser ends this page's session too.
		const revoke = async () => {
			const other = await browser.newContext({ baseURL: world.baseURL });
			expect((await other.request.post('/api/admin/session', { data: { key: TEST_HOST_KEY } })).ok()).toBe(true);
			expect((await other.request.delete('/api/admin/sessions')).ok()).toBe(true);
			await other.close();
		};
		const signInAgain = async (text: string) => {
			await expect(ana).toHaveURL(`${world.baseURL}/admin/sign-in?expired=1&next=${encodeURIComponent(here)}`);
			await ana.getByLabel('Admin key').fill(TEST_HOST_KEY);
			await ana.getByRole('button', { name: 'Sign in' }).click();
			await expect(ana).toHaveURL(new RegExp(`${here}$`));
			await expect(toastSaying(ana, t.admin.common.draftRestored)).toBeVisible();
			await expect(line1).toHaveValue(text);
			await expect(ana.getByRole('button', { name: f.save })).toBeEnabled();
		};

		// The save that finds the session gone (its cookie dropped, so the socket stays up and the PUT is what learns
		// it): no leave question, A-04, then the line again.
		await ana.goto(here);
		await line1.fill('kept words');
		await ana.context().clearCookies();
		await ana.getByRole('button', { name: f.save }).click();
		await signInAgain('kept words');

		// Revoked while typing (the admin socket's 4401): the line typed just now comes back too. (The first toast
		// goes first: sign-in never reloads the app, so it would still be up.)
		await expect(ana.getByText(t.admin.common.draftRestored)).toHaveCount(0);
		await line1.fill('typed just now');
		await revoke();
		await signInAgain('typed just now');
	} finally {
		await worker.stop();
	}
});

test('A-12 seed: a phone that is not the admin never gets the page', async ({ world }) => {
	const bo = await world.openPhone('Bo');
	const track = await world.awaitDemoTrack();
	await bo.goto(`/admin/library/${track.id}`);
	await expect(bo).not.toHaveURL(/\/admin\/library\//);
	await expect(bo.getByRole('heading', { name: f.timing.title })).toHaveCount(0);
});

test("A-12 seed: the room's host who isn't the admin gets neither the page nor the lyrics routes", async ({
	world
}) => {
	const cy = await world.openPhone('Cy');
	// The room's opt-in host (D-02): room controls, not the box's admin (owner decision 6.3).
	expect((await cy.request.post('/api/room/host')).status()).toBe(200);
	const track = await world.awaitDemoTrack();
	await cy.goto(`/admin/library/${track.id}`);
	await expect(cy).not.toHaveURL(/\/admin\/library\//);
	await expect(cy.getByRole('heading', { name: f.timing.title })).toHaveCount(0);
	// The routes the page saves through refuse it too.
	const id = encodeURIComponent(track.id);
	const put = await cy.request.put(`/api/admin/library/${id}/lyrics`, { data: { offsetMs: -100, rev: 0 } });
	expect([401, 403]).toContain(put.status());
	const undo = await cy.request.post(`/api/admin/library/${id}/lyrics/undo`, { data: { undo: 'x' } });
	expect([401, 403]).toContain(undo.status());
});
