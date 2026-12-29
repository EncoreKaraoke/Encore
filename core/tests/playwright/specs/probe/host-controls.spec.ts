// ENC-NGSET-008 (C-23 Who can do what; NG-073, AT-SET-21..23; D-02, D-40): /room/host on a real build, previewed
// (DL-BLD-58), in a real room. Sam takes host over HTTP, then drives the page; Jo is the other phone. Hand over is
// Make host on the person page now (room-person.spec.ts, AT-SET-20); Lock everything is Room settings' row.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { roomPageNamed } from '../../world/room-page';
import { toastSaying } from '../../world/toast';
import { en } from '$lib/copy/en';

const TOAST = '[data-sonner-toast][data-removed="false"]';
const ROWS = ['Skip', 'Pause and restart', 'Key and guide', 'The line', 'Change settings', 'Remove people'].concat([
	'End the night'
]);
const LOCKS = '[data-region="host-locks"]';
const row = (page: Page, name: string) => page.locator(LOCKS).getByRole('group', { name, exact: true });
const pick = (page: Page, name: string, who: 'Anyone' | 'Host') => row(page, name).getByRole('radio', { name: who });
const reads = (page: Page, name: string, who: 'Anyone' | 'Host') =>
	expect(pick(page, name, who)).toHaveAttribute('aria-checked', 'true');
const stopRow = (page: Page) => page.locator('[data-region="host-actions"]');
/** The room's own count of locked controls, as a guest on Room settings reads it under "Sam is the host" (AT-SET-11). */
const hostLine = (page: Page) => page.locator('[data-region="room-settings"] [data-pending-row]').first();
async function guestOnRoom(page: Page): Promise<void> {
	await page.goto('/room');
	await expect(hostLine(page)).toContainText('Sam is the host');
}
const nLocked = (n: number) => (n ? en.room.sheet.nLocked(n) : en.host.ctl.nothingLocked);

async function hostAt(page: Page): Promise<void> {
	expect((await page.request.post('/api/room/host')).status()).toBe(200);
	await page.goto('/room/host');
	await expect(roomPageNamed(page, 'Who can do what')).toBeVisible();
	await expect(page.locator(LOCKS)).toBeVisible();
}

/** Stop being host, asked in its row: the row opens its question, and Stop answers it. */
async function stopHost(page: Page): Promise<void> {
	await stopRow(page).getByRole('button', { name: en.confirm.stopHost.yes, exact: true }).click();
	const ask = stopRow(page).getByRole('group', { name: en.confirm.stopHost.title });
	await ask.getByRole('button', { name: en.confirm.inRow.stopAct, exact: true }).click();
}

test.describe('previewed', () => {
	test('AT-SET-21: the host at 320 sees seven Anyone / Host rows, all Anyone, then Stop being host; no hand over', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await world.openPhone('Jo');
		await sam.setViewportSize({ width: 320, height: 568 });
		await hostAt(sam);
		const names = await sam
			.locator(LOCKS)
			.getByRole('group')
			.evaluateAll((gs) =>
				gs.map((g) => document.getElementById(g.getAttribute('aria-labelledby')!)!.textContent!.trim())
			);
		expect(names).toEqual(ROWS);
		for (const name of ROWS) await reads(sam, name, 'Anyone');
		await expect(stopRow(sam).getByRole('button', { name: en.confirm.stopHost.yes })).toBeVisible();
		await expect(sam.getByRole('link', { name: /^Hand over host/ })).toHaveCount(0);
		await expect(sam.getByRole('switch')).toHaveCount(0);
	});

	// AT-W-27 (ENC-NGW-001), as NG-072 (ENC-NGSET-014, AT-SET-32) has it now: the canvas opens Who can do what on the
	// right of Room settings' two panes, named by its lit row, with no Back of its own.
	test('C-23-AT-02 (wide half), AT-W-27, AT-SET-32: at 1280 Who can do what opens on the right of the two panes', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 1280, height: 800 });
		await hostAt(sam);
		const split = sam.locator('.enc-canvas [data-region="settings-split"]');
		await expect(split.getByRole('region', { name: 'Who can do what' }).locator('[data-screen="C-23"]')).toBeVisible();
		await expect(
			split.getByRole('navigation', { name: 'Room settings' }).getByRole('link', { name: /^Who can do what/ })
		).toHaveAttribute('aria-current', 'page');
		await expect(sam.locator('[data-screen="C-23"]').getByRole('button', { name: 'Back' })).toHaveCount(0);
	});

	// Change settings holds four controls (settings, screens, crates, phases); the guest's side is proven on the
	// settings write of its own (`PUT /api/room/settings`). Skip's lock on the drawer is H-05-AT-09's.
	test('AT-SET-21, C-23-AT-05: Change settings to Host locks its four (announced); the guest is refused; Anyone opens it', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		await hostAt(sam);
		await guestOnRoom(jo);
		await expect(hostLine(jo)).toContainText(nLocked(0));
		await pick(sam, 'Change settings', 'Host').click();
		await reads(sam, 'Change settings', 'Host');
		await expect(sam.locator(`${LOCKS} p[role="status"]`)).toHaveText('Locked Change settings');
		await expect(hostLine(jo)).toContainText(nLocked(4));
		await reads(sam, 'Skip', 'Anyone');
		const write = () => jo.request.put('/api/room/settings', { data: { patch: { lyricsRomanization: true } } });
		await expect.poll(async () => (await write()).status()).toBe(403);
		expect(((await (await write()).json()) as { code: string }).code).toBe('locked');
		await pick(sam, 'Change settings', 'Anyone').click();
		await reads(sam, 'Change settings', 'Anyone');
		await expect(sam.locator(`${LOCKS} p[role="status"]`)).toHaveText('Unlocked Change settings');
		await expect(hostLine(jo)).toContainText(nLocked(0));
		await expect.poll(async () => (await write()).status()).toBe(200);
	});

	test('AT-SET-22: under Lock everything (Room settings) every row reads Host; one set to Anyone turns it off', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		await hostAt(sam);
		await guestOnRoom(jo);
		await pick(sam, 'The line', 'Host').click();
		await expect(hostLine(jo)).toContainText(nLocked(1));
		await sam.goto('/room');
		const all = sam.locator('[data-region="room-settings"]').getByRole('switch', { name: en.host.ctl.allLabel });
		await all.click();
		await expect(all).toHaveAttribute('aria-checked', 'true');
		await expect(hostLine(jo)).toContainText(en.host.locked.allPlate);
		await sam.goto('/room/host');
		for (const name of ROWS) await reads(sam, name, 'Host');
		// Skip to Anyone: Lock everything is off, and every row but Skip stays Host (nine of the ten controls).
		await pick(sam, 'Skip', 'Anyone').click();
		await reads(sam, 'Skip', 'Anyone');
		await expect(hostLine(jo)).toContainText(nLocked(9));
		await sam.reload();
		await reads(sam, 'Skip', 'Anyone');
		for (const name of ROWS.slice(1)) await reads(sam, name, 'Host');
		await sam.goto('/room');
		await expect(all).toHaveAttribute('aria-checked', 'false');
	});

	test('AT-SET-21: a guest who writes the locks is refused, and the host’s rows stay as they were', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		await hostAt(sam);
		const put = await jo.request.put('/api/room/host/locks', { data: { locks: ['skip'], all: false } });
		expect(put.status()).toBe(403);
		await guestOnRoom(jo);
		await expect(hostLine(jo)).toContainText(nLocked(0));
		await sam.reload();
		await reads(sam, 'Skip', 'Anyone');
	});

	test('C-23-AT-03: Stop being host asks in its row; Stop lands on /room with Undo, and Back reads Nobody is the host', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.goto('/');
		await hostAt(sam);
		await pick(sam, 'Skip', 'Host').click();
		await reads(sam, 'Skip', 'Host');
		// Cancel closes the question and keeps the host.
		await stopRow(sam).getByRole('button', { name: en.confirm.stopHost.yes, exact: true }).click();
		const ask = stopRow(sam).getByRole('group', { name: en.confirm.stopHost.title });
		await expect(ask).toBeVisible();
		await expect(sam.getByRole('alertdialog')).toHaveCount(0);
		await ask.getByRole('button', { name: en.state.cancel }).click();
		await expect(ask).toHaveCount(0);
		await stopHost(sam);
		await expect(sam).toHaveURL(/\/room$/);
		await expect(sam.locator(TOAST)).toContainText(en.toast.host.stopped);
		// The page's entry was replaced: Back is the page before it, never Who can do what as the host.
		await sam.goBack();
		await expect(sam).toHaveURL(/:\d+\/$/);
		await sam.goto('/room/host');
		await expect(sam.locator('[data-region="host-status"]')).toContainText('Nobody is the host');
		await expect(sam.getByRole('button', { name: 'Take host' })).toBeVisible();
	});

	test('D-40: Stop being host’s Undo makes Sam the host again with the same locks', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await hostAt(sam);
		await pick(sam, 'Skip', 'Host').click();
		await reads(sam, 'Skip', 'Host');
		await expect(sam.locator(`${LOCKS} p[role="status"]`)).toHaveText('Locked Skip');
		await stopHost(sam);
		await expect(sam).toHaveURL(/\/room$/);
		await sam.locator(TOAST).getByRole('button', { name: 'Undo' }).click();
		await expect(
			sam.locator('[data-region="room-settings"]').getByRole('switch', { name: en.host.ctl.allLabel })
		).toBeVisible();
		await sam.goto('/room/host');
		await reads(sam, 'Skip', 'Host');
		for (const name of ROWS.slice(1)) await reads(sam, name, 'Anyone');
	});

	test('C-23 §5: another phone sees who the host is and Ask; Take host from Nobody opens C-22 and Not now closes it', async ({
		world
	}) => {
		const jo = await world.openPhone('Jo');
		await jo.goto('/room/host');
		await expect(jo.locator('[data-region="host-status"]')).toContainText('Nobody is the host');
		await jo.getByRole('button', { name: 'Take host' }).click();
		const take = jo.locator('[data-region="take-host"]');
		await expect(take.getByRole('heading', { name: 'Take host?' })).toBeVisible();
		await take.getByRole('button', { name: 'Not now' }).click();
		await expect(take).toHaveCount(0);
		await expect(jo).toHaveURL(/\/room\/host$/);

		const sam = await world.openPhone('Sam');
		expect((await sam.request.post('/api/room/host')).status()).toBe(200);
		await expect(jo.locator('[data-region="host-status"]')).toContainText('Sam is the host');
		await expect(jo.locator(LOCKS)).toHaveCount(0);
		await jo.getByRole('button', { name: 'Ask Sam' }).click();
		await expect(jo.locator(TOAST)).toContainText('Asked Sam.');
	});

	test('C-23-AT-09: Tab reaches each row in order, then Stop; an arrow and Space set a row to Host', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await hostAt(sam);
		const seen: string[] = [];
		for (let i = 0; i < 40 && !seen.includes(en.confirm.stopHost.yes); i++) {
			await sam.keyboard.press('Tab');
			const name = await sam.evaluate(() => {
				const el = document.activeElement;
				if (el?.hasAttribute('data-confirm-row')) return el.textContent!.trim();
				const g = el?.closest('[data-region="host-locks"] [role="group"]');
				return g ? document.getElementById(g.getAttribute('aria-labelledby')!)!.textContent!.trim() : null;
			});
			if (name && !seen.includes(name)) seen.push(name);
		}
		expect(seen).toEqual([...ROWS, en.confirm.stopHost.yes]);
		await pick(sam, 'Skip', 'Anyone').focus();
		await sam.keyboard.press('ArrowRight');
		await expect(pick(sam, 'Skip', 'Host')).toBeFocused();
		await sam.keyboard.press('Space');
		await reads(sam, 'Skip', 'Host');
		await expect(sam.locator(`${LOCKS} p[role="status"]`)).toHaveText('Locked Skip');
	});

	test('C-23-AT-10: offline, every row and Stop are disabled and say why', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await hostAt(sam);
		await sam.context().setOffline(true);
		await expect(pick(sam, 'Skip', 'Host')).toBeDisabled({ timeout: 15_000 });
		for (const name of ROWS) await expect(pick(sam, name, 'Host')).toBeDisabled();
		// #6335: Stop stays in the Tab order, says why, and a tap toasts it and asks nothing.
		const stop = stopRow(sam).getByRole('button', { name: en.confirm.stopHost.yes });
		await expect(stop).toHaveAttribute('aria-disabled', 'true');
		await expect(stop).not.toHaveAttribute('disabled');
		await expect(stop).toHaveAccessibleDescription(new RegExp(`^${en.state.conn.tapToast}$`));
		await stop.click({ force: true });
		await expect(toastSaying(sam, en.state.conn.tapToast)).toBeVisible();
		await expect(stopRow(sam).locator('[data-confirm-row="open"]')).toHaveCount(0);
		// Nothing here is queued, so the reason is the connection alone (#5127).
		await expect(sam.locator(LOCKS)).toContainText('Reconnecting…');
		await expect(sam.locator(LOCKS)).not.toContainText('Changes wait');
		await sam.context().setOffline(false);
		await expect(pick(sam, 'Skip', 'Host')).toBeEnabled({ timeout: 20_000 });
	});

	test('C-23-AT-11: under reduced motion, asking Stop being host runs no animation over 1 ms', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await hostAt(sam);
		await stopRow(sam).getByRole('button', { name: en.confirm.stopHost.yes, exact: true }).click();
		await expect(stopRow(sam).getByRole('group', { name: en.confirm.stopHost.title })).toBeVisible();
		const ms = await sam.evaluate(() =>
			document
				.getAnimations()
				.map((a) => a.effect?.getTiming())
				.filter((x) => x && x.iterations !== Infinity)
				.map((x) => Number(x!.duration) + Number(x!.delay ?? 0))
		);
		expect(ms.filter((m) => m > 1)).toEqual([]);
	});

	// The PR's frames: HOST_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the seven rows, Change settings and Stop asked, another phone, at 390 and 1280', async ({ world }) => {
		const dir = process.env.HOST_SHOTS;
		test.skip(!dir, 'HOST_SHOTS not set');
		test.setTimeout(120_000);
		const sam = await world.openPhone('Sam');
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await hostAt(sam);
		await sam.evaluate(() => document.fonts.ready);
		for (const [w, h] of [
			[390, 844],
			[1280, 800]
		] as const) {
			await sam.setViewportSize({ width: w, height: h });
			await sam.screenshot({ path: `${dir}/c23-who-${w}.png` });
		}
		await sam.setViewportSize({ width: 390, height: 844 });
		await pick(sam, 'Skip', 'Host').click();
		await reads(sam, 'Skip', 'Host');
		await pick(sam, 'Change settings', 'Host').click();
		await expect(sam.locator(`${LOCKS} p[role="status"]`)).toHaveText('Locked Change settings');
		await stopRow(sam).getByRole('button', { name: en.confirm.stopHost.yes, exact: true }).click();
		await stopRow(sam).scrollIntoViewIfNeeded();
		await sam.screenshot({ path: `${dir}/c23-who-set-390.png` });
		const jo = await world.openPhone('Jo');
		await jo.setViewportSize({ width: 390, height: 844 });
		await jo.goto('/room/host');
		await expect(jo.locator('[data-region="host-status"]')).toContainText('Sam is the host');
		await jo.evaluate(() => document.fonts.ready);
		await jo.screenshot({ path: `${dir}/c23-other-390.png` });
	});
});
