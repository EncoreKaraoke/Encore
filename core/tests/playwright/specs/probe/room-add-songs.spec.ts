// ENC-ROOM-414 (C-14 Add songs to a crate), ENC-NGSET-006 (settings-crate-add): its own page at
// /room/crates/{id}/add, pushed from C-13, on a real build, previewed (DL-BLD-58), in a real room with Alex's crate
// "Belters" holding one made song. A row's ＋ adds that song at once. No sheet (NG-069).
// shortcut: AT-04's parity waits for the parity project's phone harness.
import type { Page } from '@playwright/test';
import { en } from '$lib/copy/en';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toastSaying } from '../../world/toast';

const a = en.room.addSongs;
const PAGE = '[data-screen="C-14"]';
const rows = (p: Page) => p.locator('[data-screen="C-13"] [data-region="crate-songs"] li[data-item]');
const field = (p: Page) => p.locator(PAGE).getByRole('textbox', { name: a.searchLabel });
const pick = (p: Page, title: string) => p.locator(`${PAGE} [data-song]`).filter({ hasText: title });
const plus = (p: Page, title: string) => pick(p, title).getByRole('button', { name: a.addOne(title) });

/** Belters holds Sweet Caroline (or all three); the other demo songs are made too, to be added. */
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
	await expect(p.locator('[data-screen="C-13"]')).toBeVisible();
	await expect(rows(p)).toHaveCount(n, { timeout: 15_000 });
}

test.describe('previewed', () => {
	test('C-14-AT-03, AT-07: Add songs pushes /room/crates/{id}/add; Back, Forward; each ＋ is one PUT with its Undo; Back is the crate', async ({
		world
	}) => {
		test.setTimeout(150_000);
		const { alex, id } = await belters(world);
		await alex.goto('/room/crates');
		await openCrate(alex, id, 1);
		await alex.locator('[data-screen="C-13"]').getByRole('link', { name: a.add }).click();
		await expect(alex).toHaveURL(new RegExp(`/room/crates/${id}/add$`));
		await expect(alex.getByRole('heading', { level: 1, name: a.title('Belters') })).toBeVisible();
		await alex.goBack();
		await expect(alex).toHaveURL(new RegExp(`/room/crates/${id}$`));
		await expect(alex.locator(PAGE)).toHaveCount(0);
		await alex.goForward();
		await expect(alex.locator(PAGE)).toBeVisible();

		// Sweet Caroline is in the crate already, so it isn't offered.
		await field(alex).fill('caroline');
		await expect(alex.locator(PAGE)).toContainText(a.none);
		const puts: unknown[] = [];
		alex.on('request', (r) => {
			if (r.method() === 'PUT' && r.url().endsWith(`/api/room/crates/${id}/items`)) puts.push(r.postDataJSON());
		});
		for (const [q, title] of [
			['prayer', 'livin-on-a-prayer'],
			['bohemian', 'bohemian-rhapsody']
		] as const) {
			await field(alex).fill(q);
			await plus(alex, title).click();
			await expect(pick(alex, title)).toHaveAttribute('data-added', 'true');
		}
		await expect(toastSaying(alex, a.added(1, 'Belters')).first()).toBeVisible();
		expect(puts).toHaveLength(2);
		for (const p of puts) expect(p as { op: string; songIds: string[] }).toMatchObject({ op: 'add-many' });
		// Still the page: an add doesn't leave it.
		await expect(alex).toHaveURL(new RegExp(`/room/crates/${id}/add$`));

		await alex.goBack();
		await expect(alex).toHaveURL(new RegExp(`/room/crates/${id}$`));
		await expect(rows(alex)).toHaveCount(3, { timeout: 10_000 });
		await alex.goBack();
		await expect(alex).toHaveURL(/\/room\/crates$/);
	});

	test('C-14 (the #6220 review): while one add is on its way its ＋ is busy and every other ＋ is off', async ({
		world
	}) => {
		test.setTimeout(150_000);
		const { alex, id } = await belters(world);
		let release = () => {};
		const held = new Promise<void>((r) => (release = r));
		await alex.route(`**/api/room/crates/${id}/items`, async (r) => {
			if (r.request().method() === 'PUT') await held;
			await r.continue();
		});
		await alex.goto(`/room/crates/${id}/add`);
		await field(alex).fill('o');
		const prayer = plus(alex, 'livin-on-a-prayer');
		const bohemian = plus(alex, 'bohemian-rhapsody');
		await expect(prayer).toBeVisible({ timeout: 15_000 });
		await prayer.click();
		await expect(prayer).toHaveAttribute('aria-busy', 'true');
		await expect(bohemian).toHaveAttribute('aria-disabled', 'true');
		const puts: string[] = [];
		alex.on('request', (r) => r.method() === 'PUT' && puts.push(r.url()));
		// Forced: Playwright won't tap an aria-disabled button, and the point is what a tap on one does.
		await bohemian.click({ force: true });
		release();
		await expect(pick(alex, 'livin-on-a-prayer')).toHaveAttribute('data-added', 'true');
		// The tap that came while it was busy added nothing, and its ＋ is open again.
		await expect(bohemian).not.toHaveAttribute('aria-disabled', 'true');
		expect(puts).toEqual([]);
	});

	test('C-14-AT-03: a cold /room/crates/{id}/add is the page itself; its back goes to the crate', async ({ world }) => {
		test.setTimeout(150_000);
		const { alex, id } = await belters(world);
		await alex.goto(`/room/crates/${id}/add`);
		await expect(alex.getByRole('heading', { level: 1, name: a.title('Belters') })).toBeVisible();
		await expect(alex.locator('[data-screen="C-13"]')).toHaveCount(0);
		await expect(alex.getByRole('dialog')).toHaveCount(0);
		await alex.locator(PAGE).getByRole('button', { name: en.nav.back }).first().click();
		await expect(alex).toHaveURL(new RegExp(`/room/crates/${id}$`));
	});

	test('C-14-AT-10: locked crates, the plate shows and the ＋ is off', async ({ world }) => {
		test.setTimeout(150_000);
		const { alex, id } = await belters(world, ['caroline', 'prayer', 'bohemian']);
		const bo = await world.openPhone('Bo');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['crates'], all: false } })).ok()).toBe(
			true
		);
		await bo.goto(`/room/crates/${id}/add`);
		await expect(bo.locator(`${PAGE} [data-region="lock-plate"]`)).toBeVisible();
		await expect(field(bo)).toBeDisabled();
	});

	test('C-14-AT-10: offline, search still answers and a ＋ says to wait, adding nothing', async ({ world }) => {
		test.setTimeout(150_000);
		const { alex, id } = await belters(world);
		await alex.goto(`/room/crates/${id}/add`);
		await field(alex).fill('prayer');
		await expect(plus(alex, 'livin-on-a-prayer')).toBeVisible();
		await alex.context().setOffline(true);
		const puts: string[] = [];
		alex.on('request', (r) => r.method() === 'PUT' && puts.push(r.url()));
		// The socket notices a few seconds in; until then a tap would still send, so tap until the page says to wait.
		await expect(async () => {
			await plus(alex, 'livin-on-a-prayer').click();
			await expect(toastSaying(alex, en.state.conn.wait)).toBeVisible({ timeout: 1_000 });
		}).toPass({ timeout: 15_000 });
		await expect(pick(alex, 'livin-on-a-prayer')).not.toHaveAttribute('data-added', 'true');
		expect(puts).toEqual([]);
		await alex.context().setOffline(false);
	});

	// The PR's frames: ADD_SHOTS=<dir> writes them; any other run skips this.
	test('frames: C-14', async ({ world }) => {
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
			await field(alex).fill('prayer');
			await expect(plus(alex, 'livin-on-a-prayer')).toBeVisible();
			await alex.waitForTimeout(500);
			await alex.screenshot({ path: `${dir}/c14-route-${width}.png` });
		}
	});
});
