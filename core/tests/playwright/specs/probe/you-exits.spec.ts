// ENC-YOU-137, ENC-NGSET-011 (G-37 Leave, log out, delete history; AR-23, AR-30, AR-34, D-35, QA-11; AT-SET-26,
// AT-SET-27, NG-069): the three exits on a real build, previewed (DL-BLD-58), each asked in its row with no sheet or
// alert: Leave on Profile, Log out on this phone and Delete your history on Account. A kept phone is reached through
// the real Keep (no fixtures run in this build). Past nights are the count's route (a real one needs an ended night);
// Delete history itself runs for real.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast, toastSaying } from '../../world/toast';
import { accountRow, ask, leaveRow } from '../../world/exits';
import { en } from '$lib/copy/en';
import { splitDots } from '$lib/copy/sep';
import { deviceWords } from '$lib/components/enc/device-words';
import { quality, watchQuality } from '../../../parity/quality';

const DIALOG = ':is([role="dialog"], [role="alertdialog"])';
const IR = en.confirm.inRow;
const ACCOUNT = '[data-screen="G-31"]';
/** The state plate's Tonight line, read as its DotLine draws it (the dots are `::before`). */
const TONIGHT = splitDots(en.you.account.stateTonight).join('');
type Exit = 'leave' | 'logout' | 'delhist';
const EXITS: Record<Exit, { path: string; act: string; keep: string }> = {
	leave: { path: '/profile', act: IR.leave('').act, keep: IR.leave('').keep },
	logout: { path: '/you/account', act: en.confirm.logout.yes, keep: en.state.cancel },
	delhist: { path: '/you/account', act: IR.delhistAct, keep: en.state.cancel }
};
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`g37-${name}.png`) });
const row = (page: Page, exit: Exit) => (exit === 'leave' ? leaveRow(page) : accountRow(page, exit));
const answer = (page: Page, name: string) => ask(page).getByRole('button', { name, exact: true });

/** Kept on this phone through the real Keep, so Log out and Delete history show. */
async function keep(page: Page): Promise<void> {
	expect((await page.request.post('/api/me/keep', { data: {} })).ok()).toBe(true);
}
/** Two past nights, so Your nights has something for Delete history to delete. */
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
/** Opens an exit's ask from its page. */
async function open(page: Page, exit: Exit): Promise<void> {
	await page.goto(EXITS[exit].path);
	await expect(row(page, exit)).toBeEnabled({ timeout: 15_000 });
	await row(page, exit).click();
	await expect(ask(page)).toBeVisible();
}

test.describe('previewed', () => {
	test('G-37-AT-01, AT-02: each asks in its row, safe answer focused, both in view at 320, quality() at four widths', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await keep(page);
		await watchQuality(page);
		for (const exit of Object.keys(EXITS) as Exit[])
			for (const [width, height] of [
				[320, 640],
				[390, 844],
				[768, 1024],
				[1280, 800]
			] as const) {
				await page.setViewportSize({ width, height });
				await open(page, exit);
				const q = exit === 'leave' ? IR.leave('').ask.slice(0, 5) : en.confirm[exit].title;
				// AT-W-29: in the canvas's words ("Log out on this device?").
				await expect(ask(page)).toContainText(width >= 600 ? deviceWords(q) : q);
				await expect(answer(page, EXITS[exit].keep)).toBeFocused();
				await expect(page.locator(DIALOG)).toHaveCount(0);
				if (width === 320) {
					await expect(answer(page, EXITS[exit].act)).toBeInViewport({ ratio: 1 });
					await expect(answer(page, EXITS[exit].keep)).toBeInViewport({ ratio: 1 });
				}
				if (width === 320 || width === 1280) await shot(page, `${exit}-${width}`);
				const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
				expect(await quality(page, opts), `${exit} at ${width}`).toEqual([]);
			}
	});

	test('G-37-AT-03, AT-05: no history entry; Stay puts it back; Leave goes to /join with its toast at the top, Back stays there, and the line drops Sam', async ({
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

		await page.goto('/profile');
		await expect(leaveRow(page)).toBeEnabled({ timeout: 15_000 });
		const before = await page.evaluate(() => history.length);
		// Open and stay: no entry, and the row is back.
		await leaveRow(page).click();
		await answer(page, EXITS.leave.keep).click();
		await expect(ask(page)).toHaveCount(0);
		await expect(leaveRow(page)).toBeFocused();
		expect(await page.evaluate(() => history.length)).toBe(before);

		await leaveRow(page).click();
		await answer(page, EXITS.leave.act).click();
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
		// Back reaches the entry before, and AR-31's guard sends it on: never a joined room page.
		await page.goBack();
		await expect(page.getByRole('group', { name: 'Room code' })).toBeVisible();
		await expect(page.locator('[data-screen="profile"], [data-region="nowbar"]')).toHaveCount(0);
		await expect(other.locator('[data-region="line"]')).not.toContainText('Sam');
	});

	test('#5195: after Leave, G-02 Back goes to the room just left, its G-01, and takes the toast with it', async ({
		world
	}) => {
		const page = await world.openPhone('Lou');
		await open(page, 'leave');
		await answer(page, EXITS.leave.act).click();
		await expect(page).toHaveURL(/\/join$/);
		await expect(toast(page).getByText(en.toast.you.left)).toBeVisible();
		await page.getByRole('button', { name: en.nav.back }).click();
		await expect(page).toHaveURL(new RegExp(`/join/${world.code}$`));
		await expect(page.locator('#join-name')).toBeVisible();
		await expect(toast(page).getByText(en.toast.you.left)).toHaveCount(0);
	});

	test('G-37-AT-06: Log out shows only kept; after it the toast says so, its rows go and Account reads Tonight', async ({
		world
	}) => {
		const page = await world.openPhone('Ana');
		await page.goto('/you/account');
		await expect(page.locator(`${ACCOUNT} h1`)).toBeFocused({ timeout: 15_000 });
		await expect(row(page, 'logout')).toHaveCount(0);
		await keep(page);
		await open(page, 'logout');
		await answer(page, EXITS.logout.act).click();
		await expect(toast(page).getByText(en.toast.you.loggedOut)).toBeVisible();
		await expect(row(page, 'logout')).toHaveCount(0);
		await expect(row(page, 'delhist')).toHaveCount(0);
		await expect(page.locator(`${ACCOUNT} h1`)).toBeFocused();
		await expect(page.locator('[data-region="account-state"]')).toContainText(TONIGHT);
		await expect(page).toHaveURL(/\/you\/account$/);
		await shot(page, 'logged-out');
		// The room's own view agrees after a reload: this phone is not kept.
		await page.reload();
		await expect(page.locator('[data-region="account-state"]')).toContainText(TONIGHT);
		await expect(row(page, 'logout')).toHaveCount(0);
	});

	test('G-37-AT-07: Delete history on Account; You’s Your nights reads 0, and /you/nights is empty', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		await keep(page);
		await pastNights(page);
		await page.goto('/you');
		const nightsRow = page
			.locator('[data-screen="G-29"] [data-region="group-doors"]')
			.getByRole('link', { name: new RegExp(en.you.nights.title) });
		await expect(nightsRow).toContainText('2');
		// ENC-NGYOU-001: Account is Profile's row.
		await page.goto('/profile');
		await page
			.locator('[data-screen="profile"]')
			.getByRole('link', { name: new RegExp(`^${en.you.account.title}`) })
			.click();
		await expect(row(page, 'delhist')).toBeEnabled({ timeout: 15_000 });
		const sent = page.waitForRequest((r) => r.url().endsWith('/api/me/history') && r.method() === 'DELETE');
		await row(page, 'delhist').click();
		await answer(page, EXITS.delhist.act).click();
		await sent;
		await expect(toast(page).getByText(en.toast.you.historyDeleted)).toBeVisible();
		await expect(ask(page)).toHaveCount(0);
		await shot(page, 'delhist-toast');
		// The real count now: the history is gone on the server.
		await page.unroute('**/api/me/nights?*');
		await page.goto('/you');
		await expect(nightsRow).toContainText('0');
		await nightsRow.click();
		await expect(page.locator('[data-screen="G-33"] [data-region="nights-empty"]')).toContainText(
			en.you.nights.emptyTitle
		);
	});

	for (const exit of ['logout', 'delhist'] as const)
		test(`#5369 nit 11: ${exit} refused with not_joined goes to /join, as Leave does`, async ({ world }) => {
			const page = await world.openPhone(exit === 'logout' ? 'Di' : 'Ed');
			await keep(page);
			const path = exit === 'logout' ? '/api/me/session' : '/api/me/history';
			await page.route(`**${path}`, (r) =>
				r.fulfill({ status: 401, contentType: 'application/json', body: '{"ok":false,"code":"not_joined"}' })
			);
			await open(page, exit);
			// The room still has this phone (only its answer says not_joined), so /join's guard sends it on to `/`: the
			// move is read off /join's own load.
			const toJoin = page.waitForRequest((r) => new URL(r.url()).pathname.startsWith('/join/__data.json'));
			await answer(page, EXITS[exit].act).click();
			await toJoin;
			await expect(page).not.toHaveURL(/\/you\/account$/);
			await expect(page.getByText(en.state.couldntSave)).toHaveCount(0);
		});

	test('G-37-AT-08, AT-11: Enter opens it with the safe answer focused; Tab goes to the act; Esc puts focus back; no animation under reduced motion', async ({
		world
	}) => {
		const page = await world.openPhone('Di');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/profile');
		await expect(leaveRow(page)).toBeEnabled({ timeout: 15_000 });
		await leaveRow(page).focus();
		await page.keyboard.press('Enter');
		await expect(answer(page, EXITS.leave.keep)).toBeFocused();
		expect(await finiteAnimations(page)).toBe(0);
		await page.keyboard.press('Tab');
		await expect(answer(page, EXITS.leave.act)).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(ask(page)).toHaveCount(0);
		expect(await finiteAnimations(page)).toBe(0);
		await expect(leaveRow(page)).toBeFocused();
	});

	test('G-37-AT-09: offline, the three rows wait; nothing is sent on reconnect', async ({ world }) => {
		const page = await world.openPhone('Eve');
		await keep(page);
		const exits: string[] = [];
		page.on('request', (r) => {
			if (/\/api\/(room\/leave|me\/session|me\/history)$/.test(r.url())) exits.push(r.url());
		});
		for (const path of ['/profile', '/you/account']) {
			const here = (Object.keys(EXITS) as Exit[]).filter((e) => EXITS[e].path === path);
			await page.goto(path);
			for (const exit of here) await expect(row(page, exit)).toBeEnabled({ timeout: 15_000 });
			await page.waitForLoadState('networkidle');
			await page.context().setOffline(true);
			for (const exit of here) await expect(row(page, exit)).toBeDisabled({ timeout: 10_000 });
			await shot(page, `offline-${path.split('/').pop()}`);
			await page.context().setOffline(false);
			for (const exit of here) await expect(row(page, exit)).toBeEnabled({ timeout: 15_000 });
		}
		await page.waitForLoadState('networkidle');
		expect(exits).toEqual([]);
	});

	test("G-37-AT-10: Leave refused with a 500 says Couldn't save · Try again; Sam is still in", async ({ world }) => {
		const page = await world.openPhone('Fay');
		await page.route('**/api/room/leave', (route) =>
			route.fulfill({ status: 500, json: { ok: false, error: { code: 'internal', retryable: true } } })
		);
		await open(page, 'leave');
		await answer(page, EXITS.leave.act).click();
		await expect(toastSaying(page, en.state.couldntSave)).toBeVisible();
		await expect(page).toHaveURL(/\/profile$/);
		await shot(page, 'leave-error');
		await page.unroute('**/api/room/leave');
		expect((await page.request.get('/api/me')).ok()).toBe(true);
	});
});
