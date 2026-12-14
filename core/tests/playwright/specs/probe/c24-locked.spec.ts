// C-24 Locked by the host on a real build, previewed (DL-BLD-58), in a real room: Zed's song on stage, Ana waiting,
// Sam a guest, Alex the host. A locked control keeps its place and opens the one locked sheet (no history entry; Esc
// gives focus back); Ask Alex reaches the host's phone; offline beats locked; the line's locked heading opens the
// sheet too; quality(page) on a locked page and with the sheet open (AT-02); every room control locked is refused and
// shows its lock (AT-11). AT-05 is flow-10-host-run's real room; AT-04 is the parity pairs; the refused-op race (AT-08)
// is the ops queue's unit test.
import type { APIResponse, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';
import { formatFailures, quality, setBigText, watchQuality } from '../../../parity/quality';
import { ROOM_CONTROLS, type RoomControl } from '$lib/contract/roles';
import { en } from '$lib/copy/en';

const BAR = '[data-region="nowbar"]';
const TOAST = '[data-sonner-toast][data-removed="false"]';
const card = (page: Page) => page.locator('[data-region="song-card"]');
const pb = (page: Page, name: string | RegExp) =>
	card(page).getByRole('group', { name: 'Playback' }).getByRole('button', { name });

async function lock(alex: Page, locks: string[]): Promise<void> {
	expect((await alex.request.post('/api/room/host')).status()).toBe(200);
	expect((await alex.request.put('/api/room/host/locks', { data: { locks, all: false } })).ok()).toBe(true);
}

test.describe('previewed', () => {
	test('C-24-AT-01, AT-03, AT-07, AT-09, AT-10: locked Skip opens the sheet; Ask Alex; offline beats locked', async ({
		world
	}) => {
		test.setTimeout(150_000);
		const { worker } = await withTurn(world, 'Ana');
		await world.openTv();
		const alex = await world.openPhone('Alex');
		await alex.goto('/');
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 320, height: 640 });
		await sam.goto('/');
		await sam.locator(`${BAR} .open`).click();
		// Hold the short fixture song on stage before Skip locks.
		await expect(pb(sam, 'Pause')).toBeEnabled({ timeout: 20_000 });
		await pb(sam, 'Pause').click();
		await expect(pb(sam, 'Resume')).toBeVisible();

		await lock(alex, ['skip']);
		const skip = pb(sam, 'Skip: locked by Alex. Ask Alex');
		await expect(skip).toBeVisible({ timeout: 10_000 });
		// AT-01 at p320 t130.
		await sam.evaluate(() => (document.documentElement.style.fontSize = '130%'));
		await expect(skip).toBeInViewport();
		const shots = process.env.C24_SHOTS;
		if (shots) await sam.screenshot({ path: `${shots}/skip-locked-320-t130.png` });

		// AT-03, AT-09: the sheet is an event sheet (no entry); focus lands on its title and Esc hands it back.
		const length = await sam.evaluate(() => history.length);
		await skip.focus();
		await sam.keyboard.press('Enter');
		const sheet = sam.getByRole('dialog', { name: 'Skip is locked' });
		await expect(sheet).toBeVisible();
		await expect(sheet).toHaveAttribute('aria-description', 'Locked by Alex');
		await expect(sheet.getByRole('heading', { name: 'Skip is locked' })).toBeFocused();
		expect(await sam.evaluate(() => history.length)).toBe(length);
		if (shots) {
			await sam.waitForTimeout(400);
			await sam.screenshot({ path: `${shots}/sheet-320-t130.png` });
		}
		await sam.keyboard.press('Escape');
		await expect(sheet).toBeHidden();
		await expect(skip).toBeFocused();
		// AT-03: Back with the sheet open closes it and stays on the page.
		const url = sam.url();
		await skip.click();
		await expect(sheet).toBeVisible();
		await sam.evaluate(() => history.back());
		await expect(sheet).toBeHidden();
		await expect(sam).toHaveURL(url);
		await expect(skip).toBeVisible();
		expect(await sam.evaluate(() => history.length)).toBe(length);

		// AT-07: Ask Alex, from the sheet, says so on both phones.
		await skip.click();
		await sheet.getByRole('button', { name: 'Ask Alex' }).click();
		await expect(sheet).toBeHidden();
		await expect(sam.locator(TOAST)).toContainText('Asked Alex. Their phone shows: Sam asked about skip.');
		await expect(alex.locator(TOAST)).toContainText('Sam asked about skip.');

		// AT-10: offline, Skip waits with the offline line and loses the lock.
		await sam.waitForLoadState('networkidle');
		await sam.context().setOffline(true);
		await expect(pb(sam, /^Skip$/)).toBeDisabled({ timeout: 6_000 });
		await expect(card(sam).locator('.pbb.lk')).toHaveCount(0);
		await sam.context().setOffline(false);
		await expect(skip).toBeVisible({ timeout: 10_000 });
		await worker.stop();
	});

	test('C-24: the line locked: its heading tag opens "The line is locked", and the sheet turns open when it lifts', async ({
		world
	}) => {
		test.setTimeout(150_000);
		const { worker } = await withTurn(world, 'Ana');
		const alex = await world.openPhone('Alex');
		const bo = await world.openPhone('Bo');
		await lock(alex, ['line']);
		// A cold /line opens the drawer at The line.
		await bo.goto('/line');
		const tag = bo.getByRole('button', { name: en.line.lockedAria('Alex') });
		await expect(tag).toBeVisible({ timeout: 10_000 });
		await tag.click();
		const sheet = bo.getByRole('dialog', { name: 'The line is locked' });
		await expect(sheet).toBeVisible();
		const shots = process.env.C24_SHOTS;
		if (shots) {
			await bo.waitForTimeout(400);
			await bo.screenshot({ path: `${shots}/line-locked-390.png` });
		}
		// The host unlocks while it shows: the sheet says so, with OK only.
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: false } })).ok()).toBe(true);
		await expect(bo.getByRole('dialog', { name: 'The line is open' })).toBeVisible({ timeout: 10_000 });
		if (shots) await bo.screenshot({ path: `${shots}/line-open-390.png` });
		await expect(bo.locator('[data-region="locked"]').getByRole('button', { name: 'Ask Alex' })).toHaveCount(0);
		await worker.stop();
	});

	test('#4988 S-06 §5: the night locked under an open End the night confirm closes it and opens C-24; the unlock leaves it shut', async ({
		world
	}) => {
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		const sam = await world.openPhone('Sam');
		await sam.goto('/now?room=1');
		await sam
			.locator('[data-room-sheet]')
			.getByRole('button', { name: new RegExp(`^${en.host.control.night.label}`) })
			.click();
		const confirm = sam.getByRole('alertdialog', { name: en.confirm.endNight.title });
		await expect(confirm).toBeVisible();
		await lock(alex, ['night']);
		await expect(confirm).toHaveCount(0, { timeout: 10_000 });
		await expect(sam.getByRole('dialog', { name: 'End the night is locked' })).toBeVisible();
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: false } })).ok()).toBe(true);
		await expect(sam.getByRole('dialog', { name: 'End the night is open' })).toBeVisible({ timeout: 10_000 });
		await expect(confirm).toHaveCount(0);
	});

	// AT-02: under Lock everything, the guest's Turns page (its plate) and the locked sheet (End the night on /room).
	const SIZES = [
		['p390', 390, 844],
		['p320', 320, 700],
		['t768', 768, 1024],
		['w1280', 1280, 800]
	] as const;
	for (const [name, width, height] of SIZES)
		test(`C-24-AT-02 at ${name}: quality(page) on a locked page and with the sheet open, t100 and t130`, async ({
			world
		}, testInfo) => {
			const alex = await world.openPhone('Alex');
			expect((await alex.request.post('/api/room/host')).status()).toBe(200);
			expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: true } })).ok()).toBe(true);
			const sam = await world.openPhone('Sam');
			await sam.setViewportSize({ width, height });
			await watchQuality(sam);
			// The wide rail's wordmark, as the other wide quality runs allow it.
			const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
			for (const big of [false, true]) {
				await sam.goto('/room/turns');
				await expect(sam.locator('[data-region="room-body"]')).toContainText('Alex is the host');
				await setBigText(sam, big);
				let failures = await quality(sam, opts);
				expect(failures, `turns t${big ? 130 : 100}: ${formatFailures(failures)}`).toEqual([]);
				await sam.screenshot({ path: testInfo.outputPath(`turns-locked-${name}-t${big ? 130 : 100}.png`) });

				await sam.goto('/room');
				await setBigText(sam, big);
				await sam
					.locator('[data-region="room-hub-areas"]')
					.getByRole('button', { name: new RegExp(`^${en.host.control.night.label}`) })
					.click();
				const sheet = sam.getByRole('dialog', { name: 'End the night is locked' });
				await expect(sheet).toBeVisible();
				await sheet.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
				failures = await quality(sam, opts);
				expect(failures, `sheet t${big ? 130 : 100}: ${formatFailures(failures)}`).toEqual([]);
			}
		});

	// AT-11, generated over C-23 §7's map: each control locked alone is refused by its endpoint with `locked` and shows
	// its lock. The WebSocket ops (playback, skip, line) are refused in the hub's unit tests (playback-cmd, who-can-skip,
	// line-move-mine); here they show their lock where the guest would tap.
	test('C-24-AT-11: every ROOM_CONTROLS value locked is refused with `locked` and shows a lock in the UI', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { page: ana, worker } = await withTurn(world, 'Ana');
		await world.openTv();
		const alex = await world.openPhone('Alex');
		const sam = await world.openPhone('Sam');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		const anaId = ((await (await ana.request.get('/api/me')).json()) as { singer: { id: string } }).singer.id;
		const hub = (label: string) =>
			sam.locator('[data-region="room-hub-areas"]').getByRole('link', { name: new RegExp(`^${label}`) });
		const onCard = async (name: RegExp) => {
			await sam.goto('/');
			await sam.locator(`${BAR} .open`).click();
			await expect(pb(sam, name)).toBeVisible({ timeout: 10_000 });
		};
		const onRoom = async (label: string) => {
			await sam.goto('/room');
			await expect(hub(label)).toContainText(en.host.locked.tag);
		};
		const MAP: Record<RoomControl, { ui: () => Promise<void>; api?: () => Promise<APIResponse> }> = {
			playback: { ui: () => onCard(/^(Pause|Resume): locked by Alex/) },
			skip: { ui: () => onCard(/^Skip: locked by Alex/) },
			// shortcut: no phone entry yet (#5674's H-05 Key and guide row); its lock is in the unit tests until it lands.
			sound: { ui: async () => {} },
			line: {
				ui: async () => {
					await sam.goto('/line');
					await expect(sam.getByRole('button', { name: en.line.lockedAria('Alex') })).toBeVisible();
				}
			},
			people: {
				ui: () => onRoom(en.host.control.people.label),
				api: () => sam.request.post(`/api/room/people/${anaId}/remove`)
			},
			screens: {
				ui: () => onRoom(en.host.control.screens.label),
				api: () => sam.request.post('/api/room/screens/invite', { data: {} })
			},
			settings: {
				ui: () => onRoom(en.room.turns.title),
				api: () => sam.request.put('/api/room/settings', { data: { patch: { whoCanSkip: 'anyone' } } })
			},
			crates: {
				ui: () => onRoom(en.host.control.crates.label),
				api: () => sam.request.post('/api/room/crates', { data: { name: 'Mine' } })
			},
			phases: {
				ui: () => onRoom(en.host.control.phases.label),
				api: () => sam.request.put('/api/room/phase', { data: { phase: 'peak' } })
			},
			night: {
				ui: async () => {
					await sam.goto('/room');
					await expect(
						sam
							.locator('[data-region="room-hub-areas"]')
							.getByRole('button', { name: new RegExp(`^${en.host.control.night.label}`) })
					).toContainText(en.host.ask('Alex'));
				},
				api: () => sam.request.post('/api/room/night/end', { data: { when: 'now' } })
			}
		};
		for (const control of ROOM_CONTROLS) {
			await test.step(control, async () => {
				expect((await alex.request.put('/api/room/host/locks', { data: { locks: [control], all: false } })).ok()).toBe(
					true
				);
				const probe = MAP[control];
				if (probe.api) {
					const res = await probe.api();
					expect(res.status(), control).toBe(403);
					expect(((await res.json()) as { code?: string }).code, control).toBe('locked');
				}
				await probe.ui();
			});
		}
		await worker.stop();
	});
});
