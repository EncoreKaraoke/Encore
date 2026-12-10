// ENC-HOST-308 (H-08; D-22, AR-04, AR-40): the phase prompt on a real build, previewed (DL-BLD-58). Phase times of
// 00:00 and 00:01 make the clock say late night all day; Ana turns Auto on from warm-up, so she is the one asked
// (no host), and the server's 10 s tick sends her the prompt, which switches a minute later with nothing on stage.
// shortcut: no fixtures run in this build, so the `?state=phaseask` parity (AT-04) and never-mid-song (AT-08, the
// server's, phases.test.ts) land with the fixture-backed probes.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { toast, toastSaying } from '../../world/toast';
import { goOffline } from '../../world/actors';
import { en } from '$lib/copy/en';

const SOON = en.toast.phase.soon('Late night');
const soon = (page: Page) => toastSaying(page, SOON);
const phaseNow = (page: Page) => page.evaluate(() => document.documentElement.dataset.phase);

async function asked(world: World) {
	const ana = await world.openPhone('Ana');
	const bo = await world.openPhone('Bo');
	for (const page of [ana, bo]) {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/');
	}
	const put = async (url: string, data: unknown) => {
		const res = await ana.request.put(url, { data });
		expect(res.status(), await res.text()).toBe(200);
	};
	await put('/api/room/phase', { phase: 'warmup' });
	await put('/api/room/settings', { patch: { phasePeakAt: 0, phaseLateAt: 1 } });
	await put('/api/room/phase', { mode: 'auto' });
	await expect(soon(ana)).toBeVisible({ timeout: 20_000 });
	return { ana, bo };
}

test.describe('previewed', () => {
	test('H-08-AT-05, AT-06, AT-03: only the asked phone gets it; Not yet sends once and says so, with no history entry', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { ana, bo } = await asked(world);
		await expect(soon(bo)).toHaveCount(0);
		const sent: string[] = [];
		ana.on('request', (r) => r.url().endsWith('/api/room/phase/pending/not-yet') && sent.push(r.method()));
		const depth = await ana.evaluate(() => history.length);
		await ana.getByRole('button', { name: en.toast.phase.notYet }).click();
		await expect(toast(ana).getByText(en.toast.phase.held)).toBeVisible({ timeout: 10_000 });
		expect(sent).toEqual(['POST']);
		expect(await ana.evaluate(() => history.length)).toBe(depth);
		await expect(soon(ana)).toHaveCount(0);
	});

	test('H-08-AT-09: a reload before it switches shows the prompt again', async ({ world }) => {
		test.setTimeout(120_000);
		const { ana } = await asked(world);
		await ana.reload();
		await expect(soon(ana)).toBeVisible({ timeout: 10_000 });
		await expect(ana.getByRole('button', { name: en.toast.phase.notYet })).toBeVisible();
	});

	test('H-08-AT-07: with no answer it switches; the asked phone gets Undo, which puts warm-up back in Auto', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { ana, bo } = await asked(world);
		const switched = en.toast.phase.switched('late night');
		await expect(toast(ana).getByText(switched)).toBeVisible({ timeout: 90_000 });
		await expect.poll(() => phaseNow(bo)).toBe('late');
		await expect(toast(bo).getByText(switched)).toHaveCount(0);
		await ana.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => phaseNow(ana), { timeout: 10_000 }).toBe('warmup');
		// Still Auto, held as Not yet holds it: the clock's next ticks (every 10 s) don't ask again (#4929).
		await ana.waitForTimeout(15_000);
		await expect(soon(ana)).toHaveCount(0);
	});

	test('H-08 §5: offline, Not yet keeps the prompt up, says Reconnecting…, and sends nothing (#4929)', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { ana } = await asked(world);
		const sent: string[] = [];
		ana.on('request', (r) => r.url().endsWith('/api/room/phase/pending/not-yet') && sent.push(r.method()));
		await goOffline(ana);
		// The banner says so first, so the tap lands offline.
		await expect(ana.getByText(en.nowbar.reconnecting).first()).toBeVisible({ timeout: 15_000 });
		const notYet = ana.getByRole('button', { name: en.toast.phase.notYet });
		await notYet.click();
		await expect(toastSaying(ana, en.nowbar.reconnecting)).toBeVisible();
		await expect(notYet).toBeEnabled();
		expect(sent).toEqual([]);
	});

	test('§11: a phase picked by hand while the prompt is up closes it, with no Undo', async ({ world }) => {
		test.setTimeout(120_000);
		const { ana } = await asked(world);
		expect((await ana.request.put('/api/room/phase', { data: { phase: 'peak' } })).status()).toBe(200);
		await expect(soon(ana)).toHaveCount(0, { timeout: 10_000 });
		await expect(toast(ana).getByText(en.toast.phase.switched('peak'))).toHaveCount(0);
	});

	test("#5085: picking the prompt's own phase by hand closes it too", async ({ world }) => {
		test.setTimeout(120_000);
		const { ana } = await asked(world);
		expect((await ana.request.put('/api/room/phase', { data: { phase: 'late' } })).status()).toBe(200);
		await expect.poll(() => phaseNow(ana), { timeout: 10_000 }).toBe('late');
		await expect(soon(ana)).toHaveCount(0, { timeout: 10_000 });
	});

	test('#5086: a new host mid-minute is asked in place of the old asker, whose prompt closes', async ({ world }) => {
		test.setTimeout(120_000);
		const { ana, bo } = await asked(world);
		expect((await bo.request.post('/api/room/host')).status()).toBe(200);
		await expect(soon(bo)).toBeVisible({ timeout: 20_000 });
		await expect(soon(ana)).toHaveCount(0, { timeout: 10_000 });
		// Ana isn't asked any more, so her answer takes the room's rule like anyone's: with phases locked, 403.
		const lock = await bo.request.put('/api/room/host/locks', { data: { locks: ['phases'], all: false } });
		expect(lock.ok()).toBe(true);
		expect((await ana.request.post('/api/room/phase/pending/not-yet')).status()).toBe(403);
	});

	test('#5087: End now closes the prompt, and none is asked inside its window', async ({ world }) => {
		test.setTimeout(120_000);
		const { ana } = await asked(world);
		expect((await ana.request.post('/api/room/night/end', { data: { when: 'now' } })).status()).toBe(200);
		await expect(soon(ana)).toHaveCount(0, { timeout: 10_000 });
		// The clock's next turns (every 10 s) ask nothing while the night is ending.
		await ana.waitForTimeout(12_000);
		await expect(soon(ana)).toHaveCount(0);
	});

	// The PR's frames: H08_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the prompt at 390 and 320, and Not yet', async ({ world }) => {
		const dir = process.env.H08_SHOTS;
		test.skip(!dir, 'H08_SHOTS not set');
		test.setTimeout(120_000);
		const { ana } = await asked(world);
		await ana.waitForTimeout(500);
		await ana.screenshot({ path: `${dir}/prompt-390.png` });
		await ana.setViewportSize({ width: 320, height: 640 });
		await ana.waitForTimeout(500);
		await ana.screenshot({ path: `${dir}/prompt-320.png` });
		await ana.getByRole('button', { name: en.toast.phase.notYet }).click();
		await expect(toast(ana).getByText(en.toast.phase.held)).toBeVisible({ timeout: 10_000 });
		await ana.waitForTimeout(400);
		await ana.screenshot({ path: `${dir}/held-320.png` });
	});
});
