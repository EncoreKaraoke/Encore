// ENC-ROOM-414 (C-14 Add songs to a crate, part 2): the sheet at /room/crates/{id}/add over C-13 on a real build,
// previewed (DL-BLD-58), in a real room with Alex's crate "Belters" holding one made song. The sheet's own states are
// tests/component/c14.spec.ts. shortcut: AT-04's parity waits for the parity project's phone harness.
import type { Page } from '@playwright/test';
import { en } from '$lib/copy/en';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const a = en.room.addSongs;
const SHEET = '[data-screen="C-14"]';
const rows = (p: Page) => p.locator('[data-screen="C-13"] [data-region="crate-songs"] li[data-item]');
const field = (p: Page) => p.locator(SHEET).getByRole('textbox', { name: a.searchLabel });
const pick = (p: Page, title: string) => p.locator(`${SHEET} [data-song]`).filter({ hasText: title });

/** Belters holds Sweet Caroline (or all three, so a guest may see it: a crate under 3 ready is the host's alone); the
 *  other demo songs are made too, to be added. */
async function belters(world: World, holds = ['caroline']): Promise<{ alex: Page; id: string }> {
	const alex = await world.openPhone('Alex');
	await startFakeWorker(world);
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, alex, q);
	const made = (await alex.request.post('/api/room/crates', { data: { name: 'Belters' } }).then((r) => r.json())) as {
		data: { id: string };
	};
	const id = made.data.id;
	const songIds = await Promise.all(holds.map(async (q) => (await world.awaitDemoTrack(q)).id));
	expect((await alex.request.put(`/api/room/crates/${id}/items`, { data: { op: 'add-many', songIds } })).ok()).toBe(
		true
	);
	return { alex, id };
}
async function openCrate(p: Page, id: string, n: number): Promise<void> {
	await p.goto(`/room/crates/${id}`);
	await expect(p.getByRole('heading', { level: 1, name: 'Belters' })).toBeVisible();
	await expect(rows(p)).toHaveCount(n, { timeout: 15_000 });
}
/** A tap before hydration opens nothing, so it is retried until the sheet shows. */
async function openAdd(p: Page): Promise<void> {
	await expect(async () => {
		await p.locator('[data-screen="C-13"]').getByRole('button', { name: en.room.crateEdit.add }).click();
		await expect(p.locator(SHEET)).toBeVisible({ timeout: 1_000 });
	}).toPass({ timeout: 15_000 });
}
async function tickFound(p: Page, q: string, title: string): Promise<void> {
	await field(p).fill(q);
	await pick(p, title).click();
	await expect(pick(p, title)).toHaveAttribute('aria-pressed', 'true');
}

test.describe('previewed', () => {
	test('C-14-AT-03, AT-07: Add songs opens /room/crates/{id}/add; Back, Forward; ticked songs go in with one PUT; Undo takes them out; Back after is C-12', async ({
		world
	}) => {
		test.setTimeout(150_000);
		const { alex, id } = await belters(world);
		await alex.goto('/room/crates');
		await openCrate(alex, id, 1);
		await openAdd(alex);
		await expect(alex).toHaveURL(new RegExp(`/room/crates/${id}/add$`));
		await expect(alex.locator(SHEET).getByRole('heading', { name: a.title('Belters') })).toBeFocused();
		await alex.goBack();
		await expect(alex).toHaveURL(new RegExp(`/room/crates/${id}$`));
		await expect(alex.locator(SHEET)).toBeHidden();
		await alex.goForward();
		await expect(alex.locator(SHEET)).toBeVisible();

		// Ticks survive a new query; Sweet Caroline is in the crate already, so it isn't offered.
		await tickFound(alex, 'prayer', 'livin-on-a-prayer');
		await tickFound(alex, 'bohemian', 'bohemian-rhapsody');
		await field(alex).fill('caroline');
		await expect(alex.locator(SHEET)).toContainText(a.none);
		const puts: unknown[] = [];
		alex.on('request', (r) => {
			if (r.method() === 'PUT' && r.url().endsWith(`/api/room/crates/${id}/items`)) puts.push(r.postDataJSON());
		});
		await alex
			.locator(SHEET)
			.getByRole('button', { name: a.addN(2) })
			.click();
		await expect(alex.locator(SHEET)).toBeHidden();
		await expect(alex).toHaveURL(new RegExp(`/room/crates/${id}$`));
		await expect(alex.locator('[data-sonner-toast]').filter({ hasText: a.added(2, 'Belters') })).toBeVisible();
		await expect(rows(alex)).toHaveCount(3, { timeout: 10_000 });
		expect(puts).toHaveLength(1);
		expect((puts[0] as { op: string; songIds: string[] }).op).toBe('add-many');
		expect((puts[0] as { songIds: string[] }).songIds).toHaveLength(2);

		await alex.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' }).click();
		await expect(rows(alex)).toHaveCount(1, { timeout: 10_000 });
		await alex.goBack();
		await expect(alex).toHaveURL(/\/room\/crates$/);
		await expect(alex.locator(SHEET)).toHaveCount(0);
	});

	test('C-14-AT-03: a cold /room/crates/{id}/add opens the sheet over C-13; closing it leaves C-13 on that entry', async ({
		world
	}) => {
		test.setTimeout(150_000);
		const { alex, id } = await belters(world);
		await alex.goto('/room/crates');
		await alex.goto(`/room/crates/${id}/add`);
		await expect(alex.locator(SHEET)).toBeVisible();
		await expect(alex.locator('[data-screen="C-13"]')).toBeAttached();
		await alex.keyboard.press('Escape');
		await expect(alex.locator(SHEET)).toBeHidden();
		await expect(alex).toHaveURL(new RegExp(`/room/crates/${id}$`));
		await alex.goBack();
		await expect(alex).toHaveURL(/\/room\/crates$/);
	});

	test('C-14-AT-10: locked crates, the URL opens C-24 in its place', async ({ world }) => {
		test.setTimeout(150_000);
		const { alex, id } = await belters(world, ['caroline', 'prayer', 'bohemian']);
		const bo = await world.openPhone('Bo');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['crates'], all: false } })).ok()).toBe(
			true
		);
		await bo.goto(`/room/crates/${id}/add`);
		const locked = bo.locator('[data-region="locked"]');
		await expect(locked).toBeVisible();
		await expect(bo.locator(SHEET)).toHaveCount(0);
		await locked.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(bo).toHaveURL(new RegExp(`/room/crates/${id}$`));
	});

	test('C-14-AT-10: offline, Add waits with the reconnecting line and ticking still works', async ({ world }) => {
		test.setTimeout(150_000);
		const { alex, id } = await belters(world);
		await openCrate(alex, id, 1);
		await openAdd(alex);
		await tickFound(alex, 'prayer', 'livin-on-a-prayer');
		await alex.context().setOffline(true);
		const add = alex.locator(`${SHEET} [data-add]`);
		await expect(add).toBeDisabled({ timeout: 6_000 });
		// P3's offline reason, kept on the dimmed button (#3548).
		await expect(add).toHaveAccessibleDescription(en.state.conn.tapToast);
		await pick(alex, 'livin-on-a-prayer').click();
		await expect(pick(alex, 'livin-on-a-prayer')).toHaveAttribute('aria-pressed', 'false');
		await alex.context().setOffline(false);
	});

	// The PR's frames: ADD_SHOTS=<dir> writes them; any other run skips this.
	test('frames: C-14 over C-13', async ({ world }) => {
		const dir = process.env.ADD_SHOTS;
		test.skip(!dir, 'ADD_SHOTS unset');
		test.setTimeout(150_000);
		const { alex, id } = await belters(world);
		for (const [width, height] of [
			[390, 844],
			[1280, 800]
		] as const) {
			await alex.setViewportSize({ width, height });
			await alex.goto(`/room/crates/${id}/add`);
			await tickFound(alex, 'prayer', 'livin-on-a-prayer');
			await alex.waitForTimeout(500);
			await alex.screenshot({ path: `${dir}/c14-route-${width}.png` });
		}
	});
});
