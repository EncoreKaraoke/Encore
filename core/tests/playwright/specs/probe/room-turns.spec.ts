// ENC-ROOM-402 (C-02 Turns; D-31, D-43, D-02, D-20): /room/turns on a real build, previewed (DL-BLD-58), in a real
// room. Also the first Room settings page with a lock (`settings`), so it carries the shell's lock-plate and offline
// tests that C-01 left to it.
// shortcut: no fixtures run in this build, so AT-02's quality matrix and AT-04's parity land with the fixture-backed
// screens; AT-06 answers the PUT with a 500 here rather than through `savefail=1`; AT-09's refused fourth Add is
// G-10's copy. AT-01 runs at 320 × t100.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const PAGE = '[data-screen="C-02"]';
// C13's segmented control is a toggle group (`role="group"`) of radios, named by the row's label.
const group = (page: Page, name: string) => page.locator(PAGE).getByRole('group', { name });
const option = (page: Page, row: string, name: string) => group(page, row).getByRole('radio', { name });
/** The whole row (label, helper or its Saving… / Saved / Couldn't save, and the control). */
const rowOf = (page: Page, name: string) =>
	page.locator(PAGE).locator('.setr', { has: page.getByRole('group', { name }) });
const settingsOf = async (page: Page) =>
	((await (await page.request.get('/api/room/settings')).json()) as { data: Record<string, unknown> }).data;

async function openTurns(page: Page): Promise<void> {
	await page.goto('/room/turns');
	await expect(page.getByRole('heading', { level: 1, name: 'Turns' })).toBeVisible();
	await expect(group(page, 'Who can skip a song')).toBeVisible();
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('C-02-AT-01, §5: at 320 the skip rule is in view; a new room reads Anyone · 3 · 5 min', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 320, height: 568 });
		await openTurns(sam);
		await expect(group(sam, 'Who can skip a song')).toBeInViewport({ ratio: 1 });
		await expect(option(sam, 'Who can skip a song', 'Anyone')).toHaveAttribute('aria-checked', 'true');
		await expect(option(sam, 'Songs per guest', '3')).toHaveAttribute('aria-checked', 'true');
		await expect(option(sam, 'Skip a quiet phone after', '5 min')).toHaveAttribute('aria-checked', 'true');
	});

	test('C-02-AT-05: Only the singer saves { whoCanSkip }, the helper follows, Saved shows; another phone sees it', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		await openTurns(sam);
		await openTurns(jo);
		// The first PUT is held, so Saving… can be seen in the helper's place while it runs (C-SET-01).
		let release: () => void = () => {};
		const held = new Promise<void>((go) => (release = go));
		let first = true;
		await sam.route('**/api/room/settings', async (route) => {
			if (route.request().method() === 'PUT' && first) {
				first = false;
				await held;
			}
			await route.continue();
		});
		const put = sam.waitForRequest((r) => r.url().endsWith('/api/room/settings') && r.method() === 'PUT');
		await option(sam, 'Who can skip a song', 'Only the singer').click();
		expect((await put).postDataJSON()).toEqual({ patch: { whoCanSkip: 'singer' } });
		const skipRow = rowOf(sam, 'Who can skip a song');
		await expect(skipRow.getByRole('status')).toHaveText('Saving…');
		await expect(option(sam, 'Who can skip a song', 'Only the singer')).toHaveAttribute('aria-checked', 'true');
		release();
		// ✓ Saved stands in the helper's place for 2 s (C-SET-01); then the helper follows the new value.
		await expect(skipRow.getByRole('status')).toHaveText('Saved');
		await expect(sam.locator(PAGE)).toContainText('Only the singer can end their own song');
		await expect(option(jo, 'Who can skip a song', 'Only the singer')).toHaveAttribute('aria-checked', 'true');
		expect((await settingsOf(sam)).whoCanSkip).toBe('singer');
		// The other two rules write their own field only.
		await option(sam, 'Songs per guest', 'No limit').click();
		await expect.poll(async () => (await settingsOf(sam)).songsPerGuest).toBeNull();
		await option(sam, 'Skip a quiet phone after', '10 min').click();
		await expect.poll(async () => (await settingsOf(sam)).presenceGraceMinutes).toBe(10);
		expect((await settingsOf(sam)).whoCanSkip).toBe('singer');
	});

	test('C-02-AT-06 (no fixture): a 500 rolls the option back with Couldn’t save, and the room keeps its value', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await openTurns(sam);
		await sam.route('**/api/room/settings', (route) =>
			route.request().method() === 'PUT'
				? route.fulfill({
						status: 500,
						contentType: 'application/json',
						body: JSON.stringify({ ok: false, code: 'internal', retryable: true })
					})
				: route.continue()
		);
		await option(sam, 'Who can skip a song', 'Only the singer').click();
		const skipRow = rowOf(sam, 'Who can skip a song');
		await expect(skipRow.getByRole('alert')).toContainText("Couldn't save");
		await expect(option(sam, 'Who can skip a song', 'Anyone')).toHaveAttribute('aria-checked', 'true');
		await expect(option(sam, 'Who can skip a song', 'Only the singer')).toHaveAttribute('aria-checked', 'false');
		await sam.unroute('**/api/room/settings');
		expect((await settingsOf(sam)).whoCanSkip).toBe('everyone');
	});

	test('C-02-AT-03: /room → Turns → two changes → Back lands on /room', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.goto('/room');
		await sam
			.getByRole('link', { name: /^Turns/ })
			.first()
			.click();
		await expect(sam).toHaveURL(/\/room\/turns$/);
		await option(sam, 'Songs per guest', '5').click();
		await expect(option(sam, 'Songs per guest', '5')).toHaveAttribute('aria-checked', 'true');
		await option(sam, 'Who can skip a song', 'Only the singer').click();
		await expect(option(sam, 'Who can skip a song', 'Only the singer')).toHaveAttribute('aria-checked', 'true');
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
	});

	test('C-02-AT-08, C-24-AT-06: Lock everything puts the plate on top and every option off, still readable; a forced PUT is 403 locked', async ({
		world
	}) => {
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: true } })).ok()).toBe(true);
		const sam = await world.openPhone('Sam');
		await openTurns(sam);
		const plate = sam.locator(`${PAGE} [data-region="lock-plate"]`);
		await expect(plate).toContainText('Alex is the host');
		// C-02 §3: the plate names the page's own area (`lockWhat`), not the whole `settings` control.
		await expect(plate).toContainText('Alex locked turns. You can look, not change. Ask Alex.');
		for (const [row, picked] of [
			['Who can skip a song', 'Anyone'],
			['Songs per guest', '3'],
			['Skip a quiet phone after', '5 min']
		] as const) {
			for (const o of await group(sam, row).getByRole('radio').all()) await expect(o).toBeDisabled();
			await expect(option(sam, row, picked)).toHaveAttribute('aria-checked', 'true');
		}
		const forced = await sam.request.put('/api/room/settings', { data: { patch: { whoCanSkip: 'singer' } } });
		expect(forced.status()).toBe(403);
		expect(((await forced.json()) as { code: string }).code).toBe('locked');
		// The host's own page stays editable.
		await openTurns(alex);
		await expect(alex.locator(`${PAGE} [data-region="lock-plate"]`)).toHaveCount(0);
		await expect(option(alex, 'Who can skip a song', 'Only the singer')).toBeEnabled();
	});

	test('C-24: the plate lifts in place when the host unlocks, and the page is editable again', async ({ world }) => {
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		await alex.request.put('/api/room/host/locks', { data: { locks: ['settings'], all: false } });
		const sam = await world.openPhone('Sam');
		await openTurns(sam);
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toBeVisible();
		await expect(option(sam, 'Songs per guest', '5')).toBeDisabled();
		await alex.request.put('/api/room/host/locks', { data: { locks: [], all: false } });
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toHaveCount(0);
		await expect(option(sam, 'Songs per guest', '5')).toBeEnabled();
		await option(sam, 'Songs per guest', '5').click();
		await expect.poll(async () => (await settingsOf(sam)).songsPerGuest).toBe(5);
	});

	test('C-02-AT-07: offline, every option is disabled with the banner, and nothing is sent', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openTurns(sam);
		const sent: string[] = [];
		sam.on('request', (r) => r.url().endsWith('/api/room/settings') && r.method() === 'PUT' && sent.push(r.url()));
		await sam.context().setOffline(true);
		await expect(option(sam, 'Who can skip a song', 'Only the singer')).toBeDisabled({ timeout: 15_000 });
		await expect(sam.getByText("Changes wait until you're back.").first()).toBeVisible();
		for (const row of ['Who can skip a song', 'Songs per guest', 'Skip a quiet phone after'])
			for (const o of await group(sam, row).getByRole('radio').all()) await expect(o).toBeDisabled();
		await option(sam, 'Songs per guest', '5').click({ force: true });
		await sam.waitForTimeout(3_000);
		expect(sent).toEqual([]);
		await sam.context().setOffline(false);
		await expect(option(sam, 'Songs per guest', '5')).toBeEnabled({ timeout: 20_000 });
	});

	test('C-02-AT-10: Tab reaches each group; the arrow moves between options and Space saves', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openTurns(sam);
		// From the title (focused on arrival), Tab reaches the three groups in order.
		const reached: string[] = [];
		for (let i = 0; i < 30 && reached.length < 3; i++) {
			await sam.keyboard.press('Tab');
			const name = await sam.evaluate(() => {
				const g = document.activeElement?.closest('[role="group"]');
				return g ? document.getElementById(g.getAttribute('aria-labelledby')!)!.textContent!.trim() : null;
			});
			if (name && !reached.includes(name)) reached.push(name);
		}
		expect(reached).toEqual(['Who can skip a song', 'Songs per guest', 'Skip a quiet phone after']);
		await option(sam, 'Who can skip a song', 'Anyone').focus();
		await sam.keyboard.press('ArrowRight');
		await expect(option(sam, 'Who can skip a song', 'Only the singer')).toBeFocused();
		await sam.keyboard.press('Space');
		await expect.poll(async () => (await settingsOf(sam)).whoCanSkip).toBe('singer');
	});

	test('C-02-AT-11: under reduced motion, a change runs no animation over 1 ms', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await openTurns(sam);
		await option(sam, 'Songs per guest', '5').click();
		const ms = await sam.evaluate(() =>
			document
				.getAnimations()
				.map((a) => a.effect?.getTiming())
				.filter((x) => x && x.iterations !== Infinity)
				.map((x) => Number(x!.duration) + Number(x!.delay ?? 0))
		);
		expect(ms.filter((m) => m > 1)).toEqual([]);
	});

	test('C-02 §3: at 1280 the area list sits beside the page with Turns current, and no Back', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 1280, height: 800 });
		await openTurns(sam);
		const areas = sam.locator(`${PAGE} [data-region="room-areas"]`);
		await expect(areas).toBeVisible();
		await expect(areas.locator('[aria-current="page"]')).toContainText('Turns');
		await expect(sam.locator('[data-region="room-head"]').getByRole('button', { name: 'Back' })).toBeHidden();
	});

	// The PR's frames: TURNS_SHOTS=<dir> writes them; any other run skips this.
	test('frames: default, Only the singer saved, locked, at 390 and 1280', async ({ world }) => {
		const dir = process.env.TURNS_SHOTS;
		test.skip(!dir, 'TURNS_SHOTS not set');
		const sam = await world.openPhone('Sam');
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await sam.setViewportSize({ width: 390, height: 844 });
		await openTurns(sam);
		await sam.waitForTimeout(500);
		await sam.screenshot({ path: `${dir}/c02-default-390.png` });
		await option(sam, 'Who can skip a song', 'Only the singer').click();
		await expect(sam.locator(PAGE)).toContainText('Saved');
		await sam.screenshot({ path: `${dir}/c02-saved-390.png` });
		await sam.setViewportSize({ width: 1280, height: 800 });
		await sam.waitForTimeout(500);
		await sam.screenshot({ path: `${dir}/c02-split-1280.png` });
		const alex = await world.openPhone('Alex');
		await alex.request.post('/api/room/host');
		await alex.request.put('/api/room/host/locks', { data: { locks: [], all: true } });
		await sam.setViewportSize({ width: 390, height: 844 });
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toBeVisible();
		await sam.waitForTimeout(500);
		await sam.screenshot({ path: `${dir}/c02-locked-390.png` });
	});
});
