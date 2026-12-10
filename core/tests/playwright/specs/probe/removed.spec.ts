// S-08 Removed from the room on a real build (S-08 §10 (c), QA-11): `room.removed-you` takes the phone to /removed
// from wherever it is, replacing that entry; the remover's Undo brings it back home. Through the (client) and
// (moment) groups, previewed (DL-BLD-58).
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';
import { joinData } from '../../world/join';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';
import type { Page } from '@playwright/test';

const S08 = '[data-screen="S-08"]';

async function idOf(by: Page, name: string): Promise<string> {
	const people = (await (await by.request.get('/api/people')).json()) as {
		here: { id: string; displayName: string }[];
	};
	const id = people.here.find((p) => p.displayName === name)?.id;
	expect(id, `${name} is in the room`).toBeTruthy();
	return id!;
}

/** Alex takes `name` out of the room; the restore token comes back. */
async function remove(alex: Page, name: string): Promise<{ id: string; undo: string }> {
	const id = await idOf(alex, name);
	const res = await alex.request.post(`/api/room/people/${id}/remove`);
	expect(res.status()).toBe(200);
	return { id, undo: ((await res.json()) as { data: { undo: string } }).data.undo };
}

test('S-08-AT-03 (QA-11): removed on /search, the phone is on /removed in its place; Back finds no room page', async ({
	world
}) => {
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	await sam.goto('/');
	await sam.goto('/search');
	await expect(sam.locator('[data-region="search"]')).toBeVisible();
	const before = await sam.evaluate(() => history.length);
	await remove(alex, 'Sam');
	await expect(sam).toHaveURL(/\/removed$/);
	await expect(sam.locator(`${S08} h1`)).toHaveText(en.state.removed.title('Alex'));
	expect(await sam.evaluate(() => history.length), '/search was replaced, not pushed over').toBe(before);
	await sam.goBack();
	// shortcut: `/` is the old home, which is also the join until G-02's switch PR (route-guard.ts JOIN_NOW).
	await expect(sam).toHaveURL(/\/$/);
	await expect(sam.locator('[data-stand-in], [data-screen="S-08"]')).toHaveCount(0);
	expect((await sam.request.get('/api/me')).status(), 'no longer in the room').toBe(401);
});

test('S-08-AT-04: the remover’s Undo within 10 s brings the phone back home with “You’re back in the room.”', async ({
	world
}) => {
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	await sam.goto('/search');
	await expect(sam.locator('[data-region="search"]')).toBeVisible();
	const { id, undo } = await remove(alex, 'Sam');
	await expect(sam.locator(S08)).toBeVisible();
	expect((await alex.request.post(`/api/room/people/${id}/restore`, { data: { undo } })).status()).toBe(200);
	await expect(sam).toHaveURL(/\/$/, { timeout: 5_000 });
	await expect(toast(sam).getByText(en.toast.restored)).toBeVisible();
	expect((await sam.request.get('/api/me')).status()).toBe(200);
});

test('a reload of /removed inside the window still recognises the remover’s Undo', async ({ world }) => {
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	await sam.goto('/search');
	await expect(sam.locator('[data-region="search"]')).toBeVisible();
	const { id, undo } = await remove(alex, 'Sam');
	await expect(sam.locator(S08)).toBeVisible();
	await sam.reload();
	await expect(sam.locator(S08)).toBeVisible();
	expect((await alex.request.post(`/api/room/people/${id}/restore`, { data: { undo } })).status()).toBe(200);
	await expect(sam).toHaveURL(/\/$/, { timeout: 5_000 });
	await expect(toast(sam).getByText(en.toast.restored)).toBeVisible();
});

test('#2471: a rejoin as someone else in another tab during the window is not the Undo', async ({ world }) => {
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	await sam.goto('/search');
	await expect(sam.locator('[data-region="search"]')).toBeVisible();
	await remove(alex, 'Sam');
	await expect(sam.locator(S08)).toBeVisible();
	// Another tab of the same phone joins as a new name: the cookie is now a joined session, but not Sam's.
	const other = await sam.context().newPage();
	expect((await other.request.post('/api/join', { data: joinData(world.code, 'Sammy') })).status()).toBe(200);
	expect((await sam.request.get('/api/me')).status()).toBe(200);
	// Past a few of the page's 1 s asks, inside the 12 s window.
	await sam.waitForTimeout(3_500);
	await expect(sam).toHaveURL(/\/removed$/);
	await expect(toast(sam).getByText(en.toast.restored)).toHaveCount(0);
});

// The song on stage skipped before the removal is D-24's, in tests/unit/server/singers/remove.test.ts.
test('S-08-AT-09: removed while on /turn, the phone goes to /removed from there too', async ({ world }) => {
	test.setTimeout(120_000);
	const { page: bo, worker } = await withTurn(world, 'Bo');
	try {
		const alex = await world.openPhone('Alex');
		// Waiting, or the stand-in for a turn screen not built yet.
		const turn = bo.locator('[data-region="turn"], [data-stand-in="turn"]');
		await bo.goto('/turn');
		await expect(turn.first()).toBeVisible();
		await remove(alex, 'Bo');
		await expect(bo).toHaveURL(/\/removed$/);
		await expect(bo.locator(`${S08} h1`)).toHaveText(en.state.removed.title('Alex'));
		await expect(turn).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});
