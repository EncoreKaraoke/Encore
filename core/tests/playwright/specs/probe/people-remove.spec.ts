// The People page (proposal 50, PR 4): anyone joined removes anyone else, with a sheet and a 10-second Undo; their
// turns leave and the name is free. Once the room's host locks `people` (D-02), only the host does.
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { joinData } from '../../world/join';
import type { Browser, Page, TestInfo } from '@playwright/test';

/** Past the server's hold (the 10-second toast plus its 2-second grace). */
const HOLD_MS = 14_000;

// A long song for the first turn, so the two behind it stay queued while the test runs.
test.use({ demoLibrary: [[...DEMO_LIBRARY, { file: 'long-night.wav', seconds: 120, hz: [196] }], { scope: 'test' }] });

/** `first` queues the long song, then a phone with two turns behind it goes away: its context closes, so it holds its
 *  name with its turns. */
async function awayWithTurns(world: World, first: Page, name: string): Promise<void> {
	const phone = await world.openPhone(name);
	for (const q of ['night', 'caroline', 'bohemian']) await readySong(world, phone, q);
	await queueReady(first, 'night');
	await queueReady(phone, 'caroline');
	await queueReady(phone, 'bohemian');
	await phone.context().close();
}

/** A fresh guest's join as `name`: 409 while someone in the room holds it. */
async function joinStatus(browser: Browser, world: World, name: string): Promise<number> {
	const ctx = await browser.newContext({ baseURL: world.baseURL });
	const status = (await ctx.request.post('/api/join', { data: joinData(world.code, name) })).status();
	await ctx.close();
	return status;
}

/** Open the sheet for `name`: a tap before hydration opens nothing, so it is retried until the sheet shows. */
async function askRemove(page: Page, name: string): Promise<void> {
	await expect(async () => {
		await page.getByRole('button', { name: `Remove ${name}` }).click();
		await expect(page.getByRole('dialog', { name: `Remove ${name}?` })).toBeVisible({ timeout: 1_000 });
	}).toPass({ timeout: 15_000 });
}

async function frame(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	const path = testInfo.outputPath(`${name}.png`);
	await page.screenshot({ path });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

const away = (page: Page) => page.getByRole('list', { name: 'Away' });
const here = (page: Page) => page.getByRole('list', { name: 'Here' });

test('a guest removes someone away: the sheet, the toast, then their turns leave and the name is free', async ({
	world,
	browser
}, testInfo) => {
	test.setTimeout(120_000);
	await startFakeWorker(world);
	const maya = await world.openPhone('Maya');
	const ana = await world.openPhone('Ana');
	await awayWithTurns(world, ana, 'Theo');
	expect(await joinStatus(browser, world, 'Theo')).toBe(409);

	for (const width of [390, 320]) {
		await maya.setViewportSize({ width, height: 844 });
		await maya.goto('/settings/people');
		await expect(away(maya).getByText('Theo')).toBeVisible();
		await expect(away(maya).getByText('2 songs')).toBeVisible();
		// With no room host, someone here can be removed too (D-02).
		await expect(here(maya).getByText('Ana')).toBeVisible();
		await expect(maya.getByRole('button', { name: 'Remove Ana' })).toHaveCount(1);
		await frame(maya, testInfo, `phone-${width}-people`);
		await askRemove(maya, 'Theo');
		// Once the sheet has finished rising.
		await maya.waitForTimeout(400);
		await frame(maya, testInfo, `phone-${width}-confirm`);
		await maya.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
	}

	await askRemove(maya, 'Theo');
	await maya.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
	await expect(maya.getByText('Theo removed')).toBeVisible();
	await expect(away(maya)).toHaveCount(0);
	// Once the toast has slid in.
	await maya.waitForTimeout(600);
	await frame(maya, testInfo, 'phone-320-toast');

	// The removal is at once (D-24): Theo's turns have left the queue and the name is free.
	await expect.poll(() => joinStatus(browser, world, 'Theo'), { timeout: 10_000, intervals: [500] }).toBe(200);
	// The Theo on the list now is the new guest who took the name, with no turns.
	await maya.reload();
	await expect(away(maya).getByText('Theo', { exact: true })).toHaveCount(1);
	await expect(maya.getByText('2 songs')).toHaveCount(0);
});

test('Undo inside the window keeps them, their turns and their name', async ({ world, browser }) => {
	test.setTimeout(120_000);
	await startFakeWorker(world);
	const maya = await world.openPhone('Maya');
	await awayWithTurns(world, maya, 'Theo');
	await maya.goto('/settings/people');
	await askRemove(maya, 'Theo');
	await maya.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
	await maya.getByRole('button', { name: 'Undo' }).click();
	await expect(away(maya).getByText('Theo')).toBeVisible();

	// Restored in place (D-24): the name is Theo's again, past the Undo window too.
	await maya.waitForTimeout(HOLD_MS);
	expect(await joinStatus(browser, world, 'Theo')).toBe(409);
	await maya.reload();
	await expect(away(maya).getByText('2 songs')).toBeVisible();
});

test('a guest removes someone here, and their phone is let go; never themselves', async ({ world }) => {
	test.setTimeout(120_000);
	const maya = await world.openPhone('Maya');
	const ana = await world.openPhone('Ana');
	const people = (await (await maya.request.get('/api/people')).json()) as {
		here: { id: string; displayName: string }[];
	};
	const self = people.here.find((p) => p.displayName === 'Maya')!.id;
	expect((await maya.request.post(`/api/room/people/${self}/remove`)).status()).toBe(409);

	await maya.goto('/settings/people');
	await askRemove(maya, 'Ana');
	await maya.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
	await expect(maya.getByText('Ana removed')).toBeVisible();
	// Ana's session ends at once (D-24): her phone is let go.
	await expect
		.poll(async () => (await ana.request.get('/api/me')).status(), { timeout: 10_000, intervals: [500] })
		.not.toBe(200);
});

// D-02: once the room's host locks `people`, a guest has no Remove and the server refuses them 403 locked.
test('with people locked by the room host, a guest is refused and the host still removes', async ({ world }) => {
	test.setTimeout(60_000);
	const hana = await world.openPhone('Hana');
	const maya = await world.openPhone('Maya');
	await world.openPhone('Ana');
	expect((await hana.request.post('/api/room/host')).status()).toBe(200);
	const locked = await hana.request.put('/api/room/host/locks', { data: { locks: ['people'], all: false } });
	expect(locked.status()).toBe(200);
	const people = (await (await maya.request.get('/api/people')).json()) as {
		here: { id: string; displayName: string; canRemove: boolean }[];
	};
	expect(people.here.every((p) => !p.canRemove)).toBe(true);
	const anaId = people.here.find((p) => p.displayName === 'Ana')!.id;
	const refused = await maya.request.post(`/api/room/people/${anaId}/remove`);
	expect(refused.status()).toBe(403);
	expect(await refused.json()).toMatchObject({ ok: false, code: 'locked' });
	await maya.goto('/settings/people');
	await expect(here(maya).getByText('Ana', { exact: true })).toBeVisible();
	await expect(maya.getByRole('button', { name: 'Remove Ana', exact: true })).toHaveCount(0);
	const removed = await hana.request.post(`/api/room/people/${anaId}/remove`);
	expect(removed.status()).toBe(200);
	const { data } = (await removed.json()) as { data: { undo: string } };
	const restore = (as: Page) => as.request.post(`/api/room/people/${anaId}/restore`, { data: { undo: data.undo } });
	expect((await restore(maya)).status(), 'a guest under the lock may not restore').toBe(403);
	expect((await restore(hana)).status()).toBe(200);
	expect((await restore(hana)).status(), 'single use').toBe(410);
});

test('the People routes answer no one who has not joined', async ({ world, browser }) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL });
	expect((await ctx.request.get('/api/people')).status()).toBe(401);
	expect((await ctx.request.post('/api/room/people/x/remove')).status()).toBe(401);
	expect((await ctx.request.post('/api/room/people/x/restore', { data: { undo: 'x' } })).status()).toBe(401);
	await ctx.close();
});
