// ENC-ROOM-402 (C-02 Turns; D-31, D-43, D-02, D-20): /room/turns on a real build, previewed (DL-BLD-58), in a real
// room. Also the first Room settings page with a lock (`settings`), so it carries the shell's lock-plate and offline
// tests that C-01 left to it.
// AT-06 through `savefail=1` is flow/room-turns-fixture.spec.ts; here a 500 answers the PUT. AT-01 runs at 320 × t100.
// shortcut: AT-04's parity pairs skip until the parity harness opens (client) pages as a joined phone (#2810).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { quality, watchQuality } from '../../../parity/quality';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toastSaying } from '../../world/toast';

const PAGE = '[data-screen="C-02"]';
// C13's segmented control is a toggle group (`role="group"`) of radios, named by the row's label.
const group = (page: Page, name: string) => page.locator(PAGE).getByRole('group', { name });
const option = (page: Page, row: string, name: string) => group(page, row).getByRole('radio', { name });
// ENC-NGSET-001: Songs in queue is a stepper (1-20, then No limit), default 10.
const QUEUE = 'Songs in queue';
const queueShown = (page: Page) => group(page, QUEUE).locator('output');
const queueFewer = (page: Page) => group(page, QUEUE).getByRole('button', { name: en.room.turns.limit.fewer });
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

/** The room's answer to each `line.add` the page sends: `ack`, or the `reject` code. */
function watchAdds(page: Page): string[] {
	const adds = new Set<string>();
	const answers: string[] = [];
	const read = (p: string | Buffer) => {
		try {
			return JSON.parse(String(p)) as { t?: string; opId?: string; code?: string; op?: { op?: string } };
		} catch {
			return {};
		}
	};
	page.on('websocket', (ws) => {
		if (!ws.url().includes('role=phone')) return;
		ws.on('framesent', (f) => {
			const m = read(f.payload);
			if (m.t === 'cmd' && m.op?.op === 'line.add' && m.opId) adds.add(m.opId);
		});
		ws.on('framereceived', (f) => {
			const m = read(f.payload);
			if ((m.t === 'ack' || m.t === 'reject') && m.opId && adds.has(m.opId)) answers.push(m.code ?? 'ack');
		});
	});
	return answers;
}

/** G-10's Add on Discover's `i`th ready tile. From Discover each time: a pick next up moves the phone to its turn. */
async function addFromDiscover(page: Page, i: number): Promise<void> {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	const tiles = page.locator('[data-shelf="ready-tonight"] [data-song-card="tile"] .open');
	await expect(tiles).toHaveCount(4, { timeout: 15_000 });
	await tiles.nth(i).click();
	const sheet = page.locator('[data-region="song-sheet"]');
	await sheet.locator('[data-region="sheet-foot"]').getByRole('button', { name: 'Add' }).click();
}

test.describe('previewed', () => {
	test('C-02-AT-01, §5: at 320 the skip rule is in view; a new room reads Anyone · 10 · 5 min', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 320, height: 568 });
		await openTurns(sam);
		// The 24 px title keeps the sign face's own spacing here, so "rn" doesn't close into "m" (phone.css).
		const title = sam.getByRole('heading', { level: 1, name: 'Turns' });
		expect(await title.evaluate((h) => getComputedStyle(h).letterSpacing)).toBe('normal');
		await expect(group(sam, 'Who can skip a song')).toBeInViewport({ ratio: 1 });
		if (process.env.TURNS_SHOTS) await sam.screenshot({ path: `${process.env.TURNS_SHOTS}/c02-title-320.png` });
		await expect(option(sam, 'Who can skip a song', 'Anyone')).toHaveAttribute('aria-checked', 'true');
		await expect(queueShown(sam)).toHaveText('10');
		await expect(option(sam, 'Skip a quiet phone after', '5 min')).toHaveAttribute('aria-checked', 'true');
	});

	test('C-02-AT-02: quality() at p320, p390, t768 and w1280; every option at least 48 px', async ({ world }) => {
		test.setTimeout(180_000);
		const sam = await world.openPhone('Sam');
		await watchQuality(sam);
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const) {
			const at = `${width}`;
			await sam.setViewportSize({ width, height });
			await openTurns(sam);
			// The split view's area list names the app (as G-36's does).
			const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
			expect(await quality(sam, opts), at).toEqual([]);
			for (const o of await sam.locator(PAGE).getByRole('radio').all()) {
				const box = (await o.boundingBox())!;
				expect(Math.min(box.width, box.height), `${at}: ${await o.innerText()}`).toBeGreaterThanOrEqual(48);
			}
		}
	});

	test('C-02-AT-09: with Songs in queue at 3 and 3 picks waiting, a fourth Add is refused with G-10’s pick_limit copy', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const worker = await startFakeWorker(world);
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		for (const q of ['caroline', 'believin', 'bohemian', 'prayer']) await readySong(world, sam, q);
		// The demo library has four songs, so the limit comes down from its default of 10 to 3.
		expect((await sam.request.put('/api/room/settings', { data: { patch: { songsPerGuest: 3 } } })).ok()).toBe(true);
		await openTurns(sam);
		await expect(queueShown(sam)).toHaveText('3');
		// Jo's song goes first and starts, so every one of Sam's picks waits (a turn on stage isn't waiting).
		const joSaid = watchAdds(jo);
		await addFromDiscover(jo, 0);
		await expect.poll(() => joSaid, { timeout: 10_000 }).toEqual(['ack']);
		const samSaid = watchAdds(sam);
		for (let i = 0; i < 4; i++) {
			await addFromDiscover(sam, i);
			await expect.poll(() => samSaid.length, { timeout: 10_000 }).toBe(i + 1);
		}
		expect(samSaid).toEqual(['ack', 'ack', 'ack', 'pick_limit']);
		// The toast on screen: the toaster's hidden live region carries the same words (#5450).
		await expect(toastSaying(sam, en.errors.pick_limit)).toBeVisible({ timeout: 10_000 });
		await worker.stop();
	});

	test('#5161: Wait for an answer reads 5 s; + saves { callWaitSec: 6 }, and − from 1 s reads Off', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await openTurns(sam);
		const wait = group(sam, 'Wait for an answer');
		await expect(wait.locator('output')).toHaveText('5 s');
		await wait.getByRole('button', { name: 'Longer wait' }).click();
		await expect(wait.locator('output')).toHaveText('6 s');
		await expect.poll(async () => (await settingsOf(sam)).callWaitSec).toBe(6);
		expect((await sam.request.put('/api/room/settings', { data: { patch: { callWaitSec: 1 } } })).ok()).toBe(true);
		await expect(wait.locator('output')).toHaveText('1 s');
		await wait.getByRole('button', { name: 'Shorter wait' }).click();
		await expect(wait.locator('output')).toHaveText('Off');
		await expect.poll(async () => (await settingsOf(sam)).callWaitSec).toBe(0);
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
		// ✓ Saved shows (C-SET-01). The lean row has no helper line to follow the value (#3695).
		await expect(skipRow.getByRole('status')).toHaveText('Saved');
		await expect(option(jo, 'Who can skip a song', 'Only the singer')).toHaveAttribute('aria-checked', 'true');
		expect((await settingsOf(sam)).whoCanSkip).toBe('singer');
		// The other two rules write their own field only.
		await queueFewer(sam).click();
		await expect.poll(async () => (await settingsOf(sam)).songsPerGuest).toBe(9);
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
		await queueFewer(sam).click();
		await expect(queueShown(sam)).toHaveText('9');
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
		// C-24 shape F: under Lock everything the plate says so, and its own Ask button names the host.
		await expect(plate.locator('b')).toHaveText('Alex is the host');
		await expect(plate.locator('p')).toContainText('Everything locked');
		await expect(plate.getByRole('button', { name: 'Ask Alex' })).toBeEnabled();
		for (const [row, picked] of [
			['Who can skip a song', 'Anyone'],
			['Skip a quiet phone after', '5 min']
		] as const) {
			for (const o of await group(sam, row).getByRole('radio').all()) await expect(o).toBeDisabled();
			await expect(option(sam, row, picked)).toHaveAttribute('aria-checked', 'true');
		}
		for (const b of await group(sam, QUEUE).getByRole('button').all()) await expect(b).toBeDisabled();
		await expect(queueShown(sam)).toHaveText('10');
		const forced = await sam.request.put('/api/room/settings', { data: { patch: { whoCanSkip: 'singer' } } });
		expect(forced.status()).toBe(403);
		expect(((await forced.json()) as { code: string }).code).toBe('locked');
		// Offline, the plate's Ask is disabled with the offline reason; it sits outside the page's disabled fieldset.
		await sam.waitForLoadState('networkidle');
		await sam.context().setOffline(true);
		await expect(plate.getByRole('button', { name: 'Ask Alex' })).toBeDisabled({ timeout: 20_000 });
		// S-01 §6 (#4983): the tap's toast is its reason, with no line beside it.
		await expect(plate.getByRole('button', { name: 'Ask Alex' })).toHaveAccessibleDescription(en.state.conn.tapToast);
		await expect(plate).not.toContainText(en.state.offlineLine);
		await sam.context().setOffline(false);
		await expect(plate.getByRole('button', { name: 'Ask Alex' })).toBeEnabled({ timeout: 20_000 });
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
		await expect(queueFewer(sam)).toBeDisabled();
		await alex.request.put('/api/room/host/locks', { data: { locks: [], all: false } });
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toHaveCount(0);
		await expect(queueFewer(sam)).toBeEnabled();
		await queueFewer(sam).click();
		await expect.poll(async () => (await settingsOf(sam)).songsPerGuest).toBe(9);
	});

	test('C-02-AT-07: offline, every option is disabled with the banner, and nothing is sent', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openTurns(sam);
		const sent: string[] = [];
		sam.on('request', (r) => r.url().endsWith('/api/room/settings') && r.method() === 'PUT' && sent.push(r.url()));
		await sam.context().setOffline(true);
		await expect(option(sam, 'Who can skip a song', 'Only the singer')).toBeDisabled({ timeout: 15_000 });
		// S-01's banner is its word and Try again alone since #3676's lean copy.
		await expect(sam.getByText(en.state.conn.chip).first()).toBeVisible();
		for (const row of ['Who can skip a song', 'Skip a quiet phone after'])
			for (const o of await group(sam, row).getByRole('radio').all()) await expect(o).toBeDisabled();
		for (const b of await group(sam, QUEUE).getByRole('button').all()) await expect(b).toBeDisabled();
		await queueFewer(sam).click({ force: true });
		await sam.waitForTimeout(3_000);
		expect(sent).toEqual([]);
		await sam.context().setOffline(false);
		await expect(queueFewer(sam)).toBeEnabled({ timeout: 20_000 });
	});

	test('C-02-AT-10: Tab reaches each group; the arrow moves between options and Space saves', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openTurns(sam);
		// From the title (focused on arrival), Tab reaches the four groups in order; the lean page (#3695) keeps the
		// quiet phone in the first card, with #5161's call wait last. The Now singing card setting went in #5305.
		const reached: string[] = [];
		for (let i = 0; i < 40; i++) {
			await sam.keyboard.press('Tab');
			const name = await sam.evaluate(() => {
				const g = document.activeElement?.closest('[role="group"]');
				return g ? document.getElementById(g.getAttribute('aria-labelledby')!)!.textContent!.trim() : null;
			});
			if (name && !reached.includes(name)) reached.push(name);
		}
		expect(reached).toEqual(['Who can skip a song', QUEUE, 'Skip a quiet phone after', 'Wait for an answer']);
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
		await queueFewer(sam).click();
		const ms = await sam.evaluate(() =>
			document
				.getAnimations()
				.map((a) => a.effect?.getTiming())
				.filter((x) => x && x.iterations !== Infinity)
				.map((x) => Number(x!.duration) + Number(x!.delay ?? 0))
		);
		expect(ms.filter((m) => m > 1)).toEqual([]);
	});

	// AT-W-27 (ENC-NGW-001): the canvas opens Turns in its centre column, one page with Back; no split list.
	test('C-02 §3, AT-W-27: at 1280 Turns opens in the centre column, with Back and no area list', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 1280, height: 800 });
		await openTurns(sam);
		await expect(sam.locator(`.enc-canvas ${PAGE}`)).toBeVisible();
		await expect(sam.locator(`${PAGE} [data-region="room-areas"]`)).toBeHidden();
		await expect(sam.locator('[data-region="room-head"]').getByRole('button', { name: 'Back' })).toBeVisible();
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
