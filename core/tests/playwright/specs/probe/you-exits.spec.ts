// ENC-YOU-137 (G-37 Leave, log out, delete history; AR-23, AR-30, AR-34, D-35, QA-11): You's three confirms on a real
// build, previewed (DL-BLD-58). A kept phone is reached through the real Keep (no fixtures run in this build).
// shortcut: AT-04's parity pairs run once G-29's switch PR serves /you unpreviewed. Past nights are the count's route
// (a real one needs an ended night); Delete history itself runs for real.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';
import { deviceWords } from '$lib/components/enc/device-words';
import { quality, watchQuality } from '../../../parity/quality';

const YOU = '[data-screen="G-29"]';
const CONFIRM = '[data-region="confirm"]';
const EXITS = { leave: en.confirm.leave, logout: en.confirm.logout, delhist: en.confirm.delhist } as const;
type Exit = keyof typeof EXITS;
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`g37-${name}.png`) });
const row = (page: Page, exit: Exit) => page.locator(`${YOU} [data-region="group-leave"] [data-row="${exit}"] button`);

/** Kept on this phone through the real Keep, so Log out and Delete history show. */
async function keep(page: Page): Promise<void> {
	expect((await page.request.post('/api/me/keep', { data: {} })).ok()).toBe(true);
}
/** Two past nights, so Delete history has something to delete (the count is the only thing the row reads). */
async function pastNights(page: Page): Promise<void> {
	await page.route('**/api/me/nights?*', async (route) => {
		const res = await route.fetch();
		const body = await res.json();
		await route.fulfill({ response: res, json: { ...body, data: { ...body.data, count: 2 } } });
	});
}
const finiteAnimations = (page: Page) =>
	page.evaluate(
		() =>
			document.getAnimations().filter((x) => x.playState === 'running' && Number(x.effect?.getTiming().duration) > 1)
				.length
	);

test.describe('previewed', () => {
	test('G-37-AT-01, AT-02: each confirm by ?state, its buttons in view at 320, and quality() at four widths', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await keep(page);
		await pastNights(page);
		await watchQuality(page);
		for (const exit of Object.keys(EXITS) as Exit[])
			for (const [width, height] of [
				[320, 640],
				[390, 844],
				[768, 1024],
				[1280, 800]
			] as const) {
				await page.setViewportSize({ width, height });
				await page.goto(`/you?state=confirm-${exit}`);
				if (width >= 600) {
					// The canvas asks in the row, focus on Cancel (ENC-NGW-002, AT-W-05).
					const pair = page.locator('[data-region="confirm-pair"]');
					// AT-W-29: in the canvas's words ("Log out on this device?").
					await expect(pair).toContainText(deviceWords(EXITS[exit].title));
					await expect(pair.locator('[data-cancel]')).toBeFocused();
					if (width === 1280) await shot(page, `${exit}-w1280`);
					const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
					expect(await quality(page, opts), `${exit} at ${width}`).toEqual([]);
					continue;
				}
				const sheet = page.locator(CONFIRM);
				await expect(sheet.getByRole('heading', { name: EXITS[exit].title })).toBeFocused();
				await expect(sheet).toContainText(EXITS[exit].body);
				if (width === 320) {
					await expect(sheet.getByRole('button', { name: EXITS[exit].yes })).toBeInViewport({ ratio: 1 });
					await expect(sheet.getByRole('button', { name: en.state.cancel })).toBeInViewport({ ratio: 1 });
					await shot(page, `${exit}-p320`);
				}
				if (width === 390) await shot(page, `${exit}-p390`);
				expect(await quality(page), `${exit} at ${width}`).toEqual([]);
			}
	});

	test('G-37-AT-03, AT-05: no history entry; Back closes a confirm; Leave goes to /join with its toast at the top, Back stays there, and the line drops Sam', async ({
		world
	}) => {
		const worker = await startFakeWorker(world);
		const page = await world.openPhone('Sam');
		const other = await world.openPhone('Bo');
		await readySong(world, page, 'caroline');
		// Bo's song takes the stage, so Sam's waits in the line.
		await queueReady(other, 'caroline');
		await queueReady(page, 'caroline');
		await worker.stop();
		await other.goto('/line');
		await expect(other.locator('[data-region="line"]')).toContainText('Sam');

		// To You in the app, so Back from it is the app's to hold.
		await page.goto('/');
		await page.locator('[data-region="nowbar"]').getByRole('link', { name: en.nav.you, exact: true }).first().click();
		await expect(page.locator(`${YOU} h1`)).toBeFocused();
		const before = await page.evaluate(() => history.length);
		// Open and cancel: no entry.
		await row(page, 'leave').click();
		await page.locator(CONFIRM).getByRole('button', { name: en.state.cancel }).click();
		await expect(page.locator(CONFIRM)).toHaveCount(0);
		expect(await page.evaluate(() => history.length)).toBe(before);
		// Back with it open closes it, on /you.
		await row(page, 'leave').click();
		await expect(page.locator(CONFIRM)).toBeVisible();
		await page.goBack();
		await expect(page.locator(CONFIRM)).toHaveCount(0);
		await expect(page).toHaveURL(/\/you$/);
		expect(await page.evaluate(() => history.length)).toBe(before);

		await row(page, 'leave').click();
		await page.locator(CONFIRM).getByRole('button', { name: en.confirm.leave.yes }).click();
		await expect(page).toHaveURL(/\/join$/);
		const left = toast(page).getByText(en.toast.you.left);
		await expect(left).toBeVisible();
		// At the top, clear of the thumb zone (C-TST-01).
		const box = await left.boundingBox();
		expect(box!.y).toBeLessThan((page.viewportSize()?.height ?? 844) / 2);
		// #5194: it settles under the code boxes (once its slide in is over), so a tap on them reaches them while it shows.
		const boxes = await page.getByRole('textbox', { name: 'Room code' }).boundingBox();
		const hit = () =>
			page.evaluate(
				([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('[data-region="code-form"]'),
				[boxes!.x + boxes!.width / 2, boxes!.y + boxes!.height / 2]
			);
		await expect.poll(hit, { message: 'the code boxes are under the toast' }).toBe(true);
		await expect(left).toBeVisible();
		await shot(page, 'left-join');
		// Back reaches Discover's entry, and AR-31's guard sends it on: never a joined room page.
		// shortcut: the guard's not-joined target is the old join at `/` until G-02's switch PR (route-guard.ts).
		await page.goBack();
		await expect(page.getByRole('group', { name: 'Room code' })).toBeVisible();
		await expect(page.locator(`${YOU}, [data-region="nowbar"]`)).toHaveCount(0);
		await expect(other.locator('[data-region="line"]')).not.toContainText('Sam');
	});

	test('#5195: after Leave, G-02 Back goes to the room just left, its G-01, and takes the toast with it', async ({
		world
	}) => {
		const page = await world.openPhone('Lou');
		await page.goto('/you');
		await row(page, 'leave').click();
		await page.locator(CONFIRM).getByRole('button', { name: en.confirm.leave.yes }).click();
		await expect(page).toHaveURL(/\/join$/);
		await expect(toast(page).getByText(en.toast.you.left)).toBeVisible();
		await page.getByRole('button', { name: en.nav.back }).click();
		await expect(page).toHaveURL(new RegExp(`/join/${world.code}$`));
		await expect(page.locator('#join-name')).toBeVisible();
		await expect(toast(page).getByText(en.toast.you.left)).toHaveCount(0);
	});

	test('G-37-AT-06: Log out shows only kept; after it the toast says so, the row goes and Account reads Tonight', async ({
		world
	}) => {
		const page = await world.openPhone('Ana');
		await page.goto('/you');
		await expect(row(page, 'logout')).toHaveCount(0);
		await keep(page);
		await page.reload();
		await row(page, 'logout').click();
		await page.locator(CONFIRM).getByRole('button', { name: en.confirm.logout.yes }).click();
		await expect(toast(page).getByText(en.toast.you.loggedOut)).toBeVisible();
		await expect(page.locator(CONFIRM)).toHaveCount(0);
		await expect(row(page, 'logout')).toHaveCount(0);
		await expect(page.locator(`${YOU} [data-region="group-about"]`)).toContainText(en.room.sheet.tonight);
		await expect(page).toHaveURL(/\/you$/);
		await shot(page, 'logged-out');
		// The room's own view agrees after a reload: this phone is not kept.
		await page.reload();
		await expect(page.locator(`${YOU} [data-region="group-about"]`)).toContainText(en.room.sheet.tonight);
		await expect(row(page, 'logout')).toHaveCount(0);
	});

	test('G-37-AT-07: Delete history; Your nights reads 0, the row waits, and /you/nights is empty', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		await keep(page);
		await pastNights(page);
		await page.goto('/you');
		const nightsRow = page
			.locator(`${YOU} [data-region="group-about"]`)
			.getByRole('link', { name: new RegExp(en.you.nights.title) });
		await expect(nightsRow).toContainText('2');
		const sent = page.waitForRequest((r) => r.url().endsWith('/api/me/history') && r.method() === 'DELETE');
		await row(page, 'delhist').click();
		await page.locator(CONFIRM).getByRole('button', { name: en.confirm.delhist.yes }).click();
		await sent;
		const deleted = toast(page).getByText(en.toast.you.historyDeleted);
		await expect(deleted).toBeVisible();
		// At the dock, as Log out's: the confirm has closed by the time it shows, not over the page's top (#5364).
		const box = await deleted.boundingBox();
		expect(box!.y).toBeGreaterThan((page.viewportSize()?.height ?? 844) / 2);
		await shot(page, 'delhist-toast');
		await expect(nightsRow).toContainText('0');
		await expect(row(page, 'delhist')).toBeDisabled();
		await page.unroute('**/api/me/nights?*');
		await nightsRow.click();
		await expect(page.locator('[data-screen="G-33"] [data-region="nights-empty"]')).toContainText(
			en.you.nights.emptyTitle
		);
	});

	for (const exit of ['logout', 'delhist'] as const)
		test(`#5369 nit 11: ${exit} refused with not_joined goes to /join, as Leave does`, async ({ world }) => {
			const page = await world.openPhone(exit === 'logout' ? 'Di' : 'Ed');
			await keep(page);
			await pastNights(page);
			await page.goto('/you');
			const path = exit === 'logout' ? '/api/me/session' : '/api/me/history';
			await page.route(`**${path}`, (r) =>
				r.fulfill({ status: 401, contentType: 'application/json', body: '{"ok":false,"code":"not_joined"}' })
			);
			// The room still has this phone (only its answer says not_joined), so /join's guard sends it on to `/`: the
			// move is read off /join's own load.
			const toJoin = page.waitForRequest((r) => new URL(r.url()).pathname.startsWith('/join/__data.json'));
			await row(page, exit).click();
			await page.locator(CONFIRM).getByRole('button', { name: EXITS[exit].yes }).click();
			await toJoin;
			await expect(page).not.toHaveURL(/\/you$/);
			await expect(page.locator(CONFIRM)).toHaveCount(0);
			await expect(page.getByText(en.state.couldntSave)).toHaveCount(0);
		});

	test('G-37-AT-08, AT-11: Enter opens it with its title focused; Tab goes ×, the danger button, Cancel, round; Esc puts focus back; no animation under reduced motion', async ({
		world
	}) => {
		const page = await world.openPhone('Di');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/you');
		await expect(page.locator(`${YOU} h1`)).toBeFocused();
		await row(page, 'leave').focus();
		await page.keyboard.press('Enter');
		const sheet = page.locator(CONFIRM);
		await expect(sheet.getByRole('heading', { name: en.confirm.leave.title })).toBeFocused();
		expect(await finiteAnimations(page)).toBe(0);
		for (const name of [en.state.close, en.confirm.leave.yes, en.state.cancel]) {
			await page.keyboard.press('Tab');
			await expect(sheet.getByRole('button', { name, exact: true })).toBeFocused();
		}
		await page.keyboard.press('Tab');
		await expect(sheet.getByRole('button', { name: en.state.close, exact: true })).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		expect(await finiteAnimations(page)).toBe(0);
		await expect(row(page, 'leave')).toBeFocused();
	});

	test('G-37-AT-09: offline, the three rows wait and say why; nothing is sent on reconnect', async ({ world }) => {
		const page = await world.openPhone('Eve');
		await keep(page);
		await pastNights(page);
		await page.goto('/you');
		await expect(row(page, 'delhist')).toBeEnabled();
		await page.waitForLoadState('networkidle');
		const exits: string[] = [];
		page.on('request', (r) => {
			if (/\/api\/(room\/leave|me\/session|me\/history)$/.test(r.url())) exits.push(r.url());
		});
		await page.context().setOffline(true);
		for (const exit of Object.keys(EXITS) as Exit[]) {
			await expect(row(page, exit)).toBeDisabled({ timeout: 10_000 });
			// Lean P3 (#3706): the reason is the tap's toast, not a line on the row.
			await expect(row(page, exit)).toHaveAccessibleDescription(new RegExp(`${en.state.conn.tapToast}$`));
		}
		await shot(page, 'offline');
		await page.context().setOffline(false);
		await expect(row(page, 'leave')).toBeEnabled({ timeout: 15_000 });
		await page.waitForLoadState('networkidle');
		expect(exits).toEqual([]);
	});

	test("G-37-AT-10: Leave refused with a 500 says Couldn't save · Try again; the sheet stays and Sam is still in", async ({
		world
	}) => {
		const page = await world.openPhone('Fay');
		await page.route('**/api/room/leave', (route) =>
			route.fulfill({ status: 500, json: { ok: false, error: { code: 'internal', retryable: true } } })
		);
		await page.goto('/you');
		await row(page, 'leave').click();
		const sheet = page.locator(CONFIRM);
		await sheet.getByRole('button', { name: en.confirm.leave.yes }).click();
		await expect(sheet.getByRole('alert')).toHaveText(en.state.couldntSave);
		await expect(sheet.getByRole('button', { name: en.confirm.leave.yes })).toBeEnabled();
		await expect(page).toHaveURL(/\/you$/);
		await shot(page, 'leave-error');
		await page.unroute('**/api/room/leave');
		expect((await page.request.get('/api/me')).ok()).toBe(true);
	});
});
