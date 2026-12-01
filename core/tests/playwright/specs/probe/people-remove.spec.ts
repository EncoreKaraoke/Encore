// The People page (proposal 50, PR 4): anyone removes someone away, with a sheet and a 10-second Undo; their turns
// leave and the name is free. Only the host removes someone who is here, and the server refuses a guest who tries.
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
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
	const status = (await ctx.request.post('/api/join', { data: { displayName: name, code: world.code } })).status();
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
		// Someone here has no Remove for a guest.
		await expect(here(maya).getByText('Ana')).toBeVisible();
		await expect(maya.getByRole('button', { name: 'Remove Ana' })).toHaveCount(0);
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

	// The name is held through the Undo window, then free: Theo's turns have left the queue.
	expect(await joinStatus(browser, world, 'Theo')).toBe(409);
	await expect
		.poll(() => joinStatus(browser, world, 'Theo'), { timeout: HOLD_MS + 10_000, intervals: [1_000] })
		.toBe(200);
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

	await maya.waitForTimeout(HOLD_MS);
	expect(await joinStatus(browser, world, 'Theo')).toBe(409);
	await maya.reload();
	await expect(away(maya).getByText('2 songs')).toBeVisible();
});

test('the server refuses a guest removing someone here; the host may, and their phone is let go', async ({ world }) => {
	test.setTimeout(120_000);
	const maya = await world.openPhone('Maya');
	const ana = await world.openPhone('Ana');
	const people = (await (await maya.request.get('/api/people')).json()) as {
		here: { id: string; displayName: string }[];
	};
	const anaId = people.here.find((p) => p.displayName === 'Ana')!.id;

	const refused = await maya.request.post(`/api/people/${anaId}/remove`);
	expect(refused.status()).toBe(403);
	const self = people.here.find((p) => p.displayName === 'Maya')!.id;
	expect((await maya.request.post(`/api/people/${self}/remove`)).status()).toBe(409);
	expect((await maya.request.get('/api/people')).ok()).toBe(true);

	await world.becomeHost(maya);
	await maya.goto('/settings/people');
	await askRemove(maya, 'Ana');
	await maya.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
	await expect(maya.getByText('Ana removed')).toBeVisible();
	// Ana's session ends with the window: her phone is back on the join screen.
	await expect
		.poll(async () => (await ana.request.get('/api/me')).status(), { timeout: HOLD_MS + 10_000, intervals: [1_000] })
		.not.toBe(200);
});

test('someone back during a guest’s Remove is listed again within a poll, and the Undo toast goes (#1614)', async ({
	world
}, testInfo) => {
	test.setTimeout(90_000);
	const maya = await world.openPhone('Maya');
	const theo = await world.openPhone('Theo');
	await maya.goto('/settings/people');
	await theo.context().setOffline(true);
	await expect(away(maya).getByText('Theo')).toBeVisible({ timeout: 30_000 });
	await askRemove(maya, 'Theo');
	await maya.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
	await expect(maya.getByText('Theo removed')).toBeVisible();
	await theo.context().setOffline(false);
	await theo.reload();
	// One poll, not the 12-second hold.
	await expect(here(maya).getByText('Theo')).toBeVisible({ timeout: 5_000 });
	await expect(maya.getByText('Theo removed')).toHaveCount(0);
	await frame(maya, testInfo, 'phone-390-back');
	// Past the hold he is still here and still joined.
	await maya.waitForTimeout(HOLD_MS);
	await expect(here(maya).getByText('Theo')).toBeVisible();
	expect((await theo.request.get('/api/me')).status()).toBe(200);
});

test('the People routes answer no one who has not joined', async ({ world, browser }) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL });
	expect((await ctx.request.get('/api/people')).status()).toBe(401);
	expect((await ctx.request.post('/api/people/x/remove')).status()).toBe(401);
	expect((await ctx.request.delete('/api/people/x/remove')).status()).toBe(401);
	await ctx.close();
});
