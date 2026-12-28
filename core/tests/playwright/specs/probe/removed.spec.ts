// S-08 Removed from the room on a real build (S-08 §10 (c), QA-11): `room.removed-you` takes the phone to /removed
// from wherever it is, replacing that entry; the remover's Undo brings it back home. Through the (client) and
// (moment) groups, previewed (DL-BLD-58).
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';
import { joinData } from '../../world/join';
import { firstSnapshot } from '../../world/flow-room';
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
	await expect(sam.locator(`${S08} h1`)).toHaveText(en.state.removed.title);
	await expect(sam.locator(S08)).toContainText(en.state.removed.body('Alex'));
	expect(await sam.evaluate(() => history.length), '/search was replaced, not pushed over').toBe(before);
	await sam.goBack();
	// `/` is a room page: its cached entry flashes, then the layout asks the guard again and it goes to Join (QA-11).
	await expect(sam).toHaveURL(/\/join$/);
	await expect(sam.locator('[data-stand-in], [data-screen="S-08"]')).toHaveCount(0);
	expect((await sam.request.get('/api/me')).status(), 'no longer in the room').toBe(401);
});

test('#5416 (DL-OWN-21): a removal keeps your playlists and their waiting edit; only the room’s waiting ops go', async ({
	world
}) => {
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	await sam.goto('/search');
	// Who the phone is, once its snapshot named Sam (forgetPlaylists writes it).
	await expect.poll(() => sam.evaluate(() => localStorage.getItem('enc.playlist.owner.v1'))).toBeTruthy();
	// The edit stays waiting: a pass that sent it would hear `p1` refused and drop it before the removal (#5791).
	await sam.route('**/api/me/playlists/p1/items', (r) => r.abort());
	const kept = await sam.evaluate(() => {
		const { owner } = JSON.parse(localStorage.getItem('enc.playlist.owner.v1')!) as { owner: string };
		const lists = JSON.stringify({ owner, lists: [{ id: 'p1', name: 'Road trip', count: 1, readyCount: 1 }] });
		localStorage.setItem('enc.playlists.v1', lists);
		const edit = { kind: 'http', opId: 'op-edit', nightId: '', singerId: '', method: 'PUT', owner, body: {} };
		const add = { kind: 'cmd', opId: 'op-add', nightId: 'n', singerId: 's', op: { op: 'line.add' } };
		localStorage.setItem('enc-ops', JSON.stringify([{ ...edit, path: '/api/me/playlists/p1/items' }, add]));
		return lists;
	});
	await remove(alex, 'Sam');
	await expect(sam.locator(`${S08}`)).toContainText(en.state.removed.body('Alex'));
	const left = () =>
		sam.evaluate(() => ({
			lists: localStorage.getItem('enc.playlists.v1'),
			ops: (JSON.parse(localStorage.getItem('enc-ops') ?? '[]') as { opId: string }[]).map((q) => q.opId)
		}));
	expect(await left()).toEqual({ lists: kept, ops: ['op-edit'] });
	// A reload's first snapshot names no one; the lists and the edit still stay.
	const snapshot = firstSnapshot(sam);
	await sam.reload();
	await expect(sam.locator(S08)).toBeVisible();
	await snapshot;
	expect(await left(), 'after a reload').toEqual({ lists: kept, ops: ['op-edit'] });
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
	const { page: bo, worker } = await withTurn(world, 'Bo', { waiting: true });
	try {
		const alex = await world.openPhone('Alex');
		// Waiting, or the stand-in for a turn screen not built yet.
		const turn = bo.locator('[data-region="turn"], [data-stand-in="turn"]');
		await bo.goto('/turn');
		await expect(turn.first()).toBeVisible();
		await remove(alex, 'Bo');
		await expect(bo).toHaveURL(/\/removed$/);
		await expect(bo.locator(S08)).toContainText(en.state.removed.body('Alex'));
		await expect(turn).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});
