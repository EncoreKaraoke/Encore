// AT-W-30 (F-12, wide.md "Home shelves"): on the canvas the home has no shelf cog; Profile has a Home shelves row,
// whose page gives each shelf Show on home (this phone only) and a crate shelf Feature on every phone, which opens
// Crates. On a real build, previewed, in a room where Sam made Belters and Duets (three ready songs each), so Discover
// shows them as More crates. Under 64em nothing changes: the cog stays and Profile has no such row.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';

const s = en.wide.shelves;
const MORE = '[data-region="crate-tiles"]';
const PAGE = '[data-screen="home-shelves"]';

const shot = async (page: Page, name: string) => {
	const dir = process.env.PLAYLIST_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
};

async function room(world: World) {
	await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, sam, q);
	const lib = (await sam.request.get('/api/library').then((r) => r.json())) as { library: { id: string }[] };
	const songIds = lib.library.map((x) => x.id);
	for (const name of ['Belters', 'Duets']) {
		const made = await sam.request.post('/api/room/crates', { data: { name } });
		expect(made.ok(), name).toBe(true);
		const id = ((await made.json()) as { data: { id: string } }).data.id;
		const add = { op: 'add-many', songIds };
		expect((await sam.request.put(`/api/room/crates/${id}/items`, { data: add })).ok(), name).toBe(true);
	}
	return sam;
}

const cog = (page: Page) => page.locator(`${MORE} a[data-cog-for]`);
const shelfRow = (page: Page) => page.getByRole('link', { name: new RegExp(`^${s.title}`) });

test.describe('previewed', () => {
	test('AT-W-30: at 1180 the home has no cog; Profile › Home shelves hides a shelf on this phone only', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const sam = await room(world);
		const bo = await world.openPhone('Bo');
		await sam.setViewportSize({ width: 1180, height: 820 });
		await sam.goto('/');
		await expect(sam.locator(MORE)).toBeVisible({ timeout: 15_000 });
		await expect(cog(sam)).toHaveCount(0);

		await shot(sam, 'home-1180x820');
		await sam.goto('/profile');
		await expect(shelfRow(sam)).toBeVisible();
		await shot(sam, 'profile-1180x820');
		await shelfRow(sam).click();
		await expect(sam).toHaveURL(/\/profile\/shelves$/);
		// ENC-NGSET-015: on Profile's right side, named by its lit row.
		await expect(sam.locator('[data-region="settings-split"]').getByRole('region', { name: s.title })).toBeVisible();
		const page = sam.locator(PAGE);
		await expect(page.locator('[data-shelf]')).toHaveCount(7);
		await expect(page.getByRole('switch', { name: s.show })).toHaveCount(7);
		await expect(page.getByText(s.justHere, { exact: true })).toHaveCount(7);
		// The room can only feature a crate: the two crate shelves have the row, and it opens Crates.
		const feature = page.getByRole('link', { name: new RegExp(`^${s.feature}`) });
		await expect(feature).toHaveCount(2);
		await expect(page.locator('[data-shelf="crates"]').getByRole('link')).toHaveAttribute('href', '/room/crates');
		await shot(sam, 'home-shelves-1180x820');

		const crates = page.locator('[data-shelf="crates"]').getByRole('switch', { name: s.show });
		await expect(crates).toBeChecked();
		await crates.click();
		await expect(crates).not.toBeChecked();
		await sam
			.getByRole('button', { name: en.nav.back })
			.or(sam.getByRole('link', { name: en.nav.back }))
			.first()
			.click();
		await expect(sam).toHaveURL(/\/profile$/);

		// Home: More crates is gone here, and stays gone after a reload (the device store), but not on Bo's phone.
		await sam.goto('/');
		await expect(sam.locator('[data-shelf]').first()).toBeVisible({ timeout: 15_000 });
		await expect(sam.locator(MORE)).toHaveCount(0);
		await sam.reload();
		await expect(sam.locator('[data-shelf]').first()).toBeVisible({ timeout: 15_000 });
		await expect(sam.locator(MORE)).toHaveCount(0);
		// No flash on a cold load: the lists stream, so the server's paint draws no shelves for anyone and the phone draws
		// them knowing what it hid. If the shelves ever render on the server, it must learn the hidden list (a cookie copy).
		const html = async (p: Page) => (await p.request.get('/')).text();
		expect(await html(bo)).not.toContain('data-region="crate-tiles"');
		expect(await html(sam)).not.toContain('data-region="crate-tiles"');
		await bo.setViewportSize({ width: 1180, height: 820 });
		await bo.goto('/');
		await expect(bo.locator(MORE)).toBeVisible({ timeout: 15_000 });

		// Back on: it shows again.
		await sam.goto('/profile/shelves');
		await page.locator('[data-shelf="crates"]').getByRole('switch', { name: s.show }).click();
		await sam.goto('/');
		await expect(sam.locator(MORE)).toBeVisible({ timeout: 15_000 });
	});

	test('AT-W-30: under 64em the crate cog stays and Profile has no Home shelves row', async ({ world }) => {
		test.setTimeout(240_000);
		const sam = await room(world);
		await sam.setViewportSize({ width: 390, height: 844 });
		await sam.goto('/');
		await expect(sam.locator(MORE)).toBeVisible({ timeout: 15_000 });
		await expect(cog(sam)).toHaveCount(1);
		await sam.goto('/profile');
		await expect(sam.getByRole('switch', { name: en.you.phone.rmLabel })).toBeVisible();
		await expect(shelfRow(sam)).toHaveCount(0);
	});
});
