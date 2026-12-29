// ENC-NGSET-010 This box (settings.md §1 room-settings-admin, settings-box): the Server admin's phone ends Room settings
// with a quiet This box row; a guest has no row and the route is not found (AT-SET-25). Processing at once stops at
// the room's Songs in queue (AT-SET-03).
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { t } from '$lib/copy';

const k = t.room.box;

/** A joined phone that is also signed in as the box's admin, as the boot link makes it (`me.isAdmin`, #5274). */
async function adminPhone(world: World): Promise<Page> {
	const page = await world.openPhone('Ada');
	await world.becomeHost(page);
	return page;
}
const boxRow = (page: Page) => page.getByRole('link', { name: k.title });

test('AT-SET-25: the admin’s Room settings ends with This box, which shows its rows', async ({ world }) => {
	const page = await adminPhone(world);
	await page.goto('/room');
	await expect(page.locator('[data-region="box-group"]').getByRole('link')).toHaveText(k.title);
	await boxRow(page).click();
	await expect(page).toHaveURL(/\/room\/box$/);
	const box = page.locator('[data-region="this-box"]');
	for (const label of [k.signedIn, k.stems, k.reader, k.timing, k.quality, k.remake, k.source, k.workers, k.join])
		await expect(box.getByText(label, { exact: true })).toBeVisible();
	for (const label of [k.library, k.accounts, k.stats, k.logs, k.server, k.signOut])
		await expect(box.getByText(label, { exact: true })).toBeVisible();
	await expect(box.getByRole('link', { name: k.workers })).toHaveAttribute('href', '/admin/workers');
});

test('AT-SET-25: a guest has no This box row, and its route answers not found', async ({ world }) => {
	const guest = await world.openPhone('Gus');
	await guest.goto('/room');
	await expect(guest.locator('[data-region="room-settings"]')).toBeVisible();
	await expect(boxRow(guest)).toHaveCount(0);
	expect((await guest.goto('/room/box'))?.status()).toBe(404);
});

test('AT-SET-25: a party host who is not the box’s admin has no This box row, and its route answers not found', async ({
	world
}) => {
	const host = await world.openPhone('Hal');
	expect((await host.request.post('/api/room/host')).status()).toBe(200);
	await host.goto('/room');
	await expect(host.locator('[data-region="room-settings"]')).toBeVisible();
	await expect(boxRow(host)).toHaveCount(0);
	expect((await host.goto('/room/box'))?.status()).toBe(404);
	expect((await host.request.get('/api/admin/rules')).ok()).toBe(false);
});

test('AT-SET-03: Processing at once holds at the room’s 10; a PUT of 5 is refused and changes nothing', async ({
	world
}) => {
	const page = await adminPhone(world);
	await page.goto('/room/box');
	const per = page.getByRole('group', { name: k.processing });
	await expect(per.locator('output')).toHaveText('10');
	await expect(per.getByRole('button', { name: k.fewer })).toBeDisabled();
	// The row's second line says why, and the disabled minus reads it as its description.
	await expect(page.locator('.setr', { has: per }).locator('small')).toHaveText(k.atLeast(10));
	await expect(per.getByRole('button', { name: k.fewer })).toHaveAccessibleDescription(k.atLeast(10));
	const res = await page.request.put('/api/admin/rules', { data: { perSinger: 5 } });
	expect(res.status()).toBe(409);
	expect((await res.json()).code).toBe('below_queue_limit');
	expect((await (await page.request.get('/api/admin/rules')).json()).data.perSinger).toBe(10);
});
