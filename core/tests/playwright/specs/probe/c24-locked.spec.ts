// C-24 Locked by the host on a real build, previewed (DL-BLD-58), in a real room: Zed's song on stage, Ana waiting,
// Sam a guest, Alex the host. ENC-NGSET-008 (AT-SET-23): a locked control keeps its place, and a tap toasts "Alex
// locked this" with Ask Alex and opens nothing (no dialog, no history entry); Ask Alex reaches the host's phone;
// offline beats locked; the line's locked heading toasts too; quality(page) on a locked page (AT-02); every room
// control locked is refused and shows its lock (AT-11). AT-05 is flow-10-host-run's real room; the refused-op race
// (AT-08) is the ops queue's unit test.
import type { APIResponse, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';
import { formatFailures, quality, watchQuality } from '../../../parity/quality';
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
	test('C-24-AT-01, AT-07, AT-10, AT-SET-23: locked Skip toasts "Alex locked this"; Ask Alex; offline beats locked', async ({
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
		await sam.locator(`${BAR} .handle`).click();
		// Hold the short fixture song on stage before Skip locks.
		await expect(pb(sam, 'Pause')).toBeEnabled({ timeout: 20_000 });
		await pb(sam, 'Pause').click();
		await expect(pb(sam, 'Resume')).toBeVisible();

		await lock(alex, ['skip']);
		const skip = pb(sam, 'Skip: locked by Alex. Ask Alex');
		await expect(skip).toBeVisible({ timeout: 10_000 });
		// AT-01 at p320.
		await expect(skip).toBeInViewport();
		const shots = process.env.C24_SHOTS;
		if (shots) await sam.screenshot({ path: `${shots}/skip-locked-320.png` });

		// AT-SET-23: a tap (here Enter) toasts and opens nothing: no dialog, no history entry, and focus stays on Skip.
		const length = await sam.evaluate(() => history.length);
		const url = sam.url();
		await skip.focus();
		await sam.keyboard.press('Enter');
		const toast = sam.locator(TOAST).filter({ hasText: en.host.locked.toast('Alex') });
		await expect(toast).toBeVisible();
		// Now is a page (ENC-NGBE-090), so no dialog opens over it.
		await expect(sam.getByRole('dialog')).toHaveCount(0);
		await expect(sam.getByRole('dialog', { name: /locked/ })).toHaveCount(0);
		await expect(skip).toBeFocused();
		await expect(sam).toHaveURL(url);
		expect(await sam.evaluate(() => history.length)).toBe(length);
		if (shots) await sam.screenshot({ path: `${shots}/toast-320.png` });

		// AT-07: Ask Alex, the toast's action, says so on both phones.
		await toast.getByRole('button', { name: 'Ask Alex' }).click();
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

	test('C-24, AT-SET-23: the line locked: its heading tag toasts "Alex locked this", and the tag goes when it lifts', async ({
		world
	}) => {
		test.setTimeout(150_000);
		const { worker } = await withTurn(world, 'Ana');
		const alex = await world.openPhone('Alex');
		const bo = await world.openPhone('Bo');
		await lock(alex, ['line']);
		// A cold /line is Now on a phone, The line in it.
		await bo.goto('/line');
		const tag = bo.getByRole('button', { name: en.line.lockedAria('Alex') });
		await expect(tag).toBeVisible({ timeout: 10_000 });
		await tag.click();
		await expect(bo.locator(TOAST)).toContainText(en.host.locked.toast('Alex'));
		await expect(bo.getByRole('dialog', { name: /locked/ })).toHaveCount(0);
		const shots = process.env.C24_SHOTS;
		if (shots) await bo.screenshot({ path: `${shots}/line-locked-390.png` });
		// The host unlocks: the tag goes.
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: false } })).ok()).toBe(true);
		await expect(tag).toHaveCount(0, { timeout: 10_000 });
		await worker.stop();
	});

	test('#4988 S-06 §5: the night locked under an open End the night confirm closes it and toasts; the unlock leaves it shut', async ({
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
		await expect(sam.locator(TOAST)).toContainText(en.host.locked.toast('Alex'));
		await expect(sam.getByRole('dialog', { name: /locked/ })).toHaveCount(0);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: false } })).ok()).toBe(true);
		const night = sam
			.locator('[data-room-sheet]')
			.getByRole('button', { name: new RegExp(`^${en.host.control.night.label}`) });
		await expect(night).toBeVisible();
		await expect(night).not.toHaveAccessibleName(/locked/, { timeout: 10_000 });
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
		test(`C-24-AT-02 at ${name}: quality(page) on a locked page and with the sheet open`, async ({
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
			await sam.goto('/room/turns');
			await expect(sam.locator('[data-region="room-body"]')).toContainText('Alex is the host');
			let failures = await quality(sam, opts);
			expect(failures, `turns: ${formatFailures(failures)}`).toEqual([]);
			await sam.screenshot({ path: testInfo.outputPath(`turns-locked-${name}.png`) });

			// ENC-NGSET-003: a guest under a host has no End the night row, so Room settings itself, its areas Locked.
			await sam.goto('/room');
			await expect(sam.locator('[data-region="room-group"]')).toContainText(en.host.locked.tag);
			failures = await quality(sam, opts);
			expect(failures, `room settings: ${formatFailures(failures)}`).toEqual([]);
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
			sam.locator('[data-region="room-group"]').getByRole('link', { name: new RegExp(`^${label}`) });
		const onCard = async (name: RegExp) => {
			await sam.goto('/');
			await sam.locator(`${BAR} .handle`).click();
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
				ui: () => onRoom(en.line.everyone),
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
				// ENC-NGSET-003: Phases has no Room settings row until ENC-NGSET-009 puts The night on Turns; its page's plate.
				ui: async () => {
					await sam.goto('/room/phases');
					await expect(sam.locator('[data-region="room-body"]')).toContainText('Alex is the host');
				},
				api: () => sam.request.put('/api/room/phase', { data: { phase: 'peak' } })
			},
			night: {
				// ENC-NGSET-003: End the night is the host's row, so a guest under a host sees none to tap.
				ui: async () => {
					await sam.goto('/room');
					await expect(sam.locator('[data-region="room-settings"]')).toBeVisible();
					await expect(
						sam.locator('[data-region="room-settings"]').getByRole('button', { name: en.host.control.night.label })
					).toHaveCount(0);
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
