// A-12's lyrics fix (#2822, #2090): /admin/library/[mediaId]'s Which lyrics, Timing and Fix the words, one Save,
// admin only, reached from A-11's song sheet. Real endpoints and a fake worker; a line edit's re-time is the worker's.
import { test, expect } from '../../world/fixtures';
import { t } from '$lib/copy/en-admin';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { readySong } from '../../world/actors';
import type { Page } from '@playwright/test';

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

		// From A-11: the song's Fix opens its A-12 page.
		await ana.goto('/admin/library');
		await ana.locator(`[data-song="${track.id}"]`).getByRole('link', { name: 'Fix', exact: true }).click();
		await expect(ana).toHaveURL(new RegExp(`/admin/library/${track.id}$`));
		await expect(ana.getByRole('heading', { level: 1, name: track.title })).toBeVisible();
		await expect(ana.getByRole('heading', { name: f.timing.title })).toBeVisible();
		const save = ana.getByRole('button', { name: f.save });
		await expect(save).toBeDisabled();
		await expect(ana.getByText(f.changeToSave)).toBeVisible();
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
		await expect(ana.getByText(f.saved)).toBeVisible();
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
