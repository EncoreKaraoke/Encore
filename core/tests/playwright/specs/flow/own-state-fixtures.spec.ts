// #2840 on an ENCORE_FIXTURES=1 build: prototype states that had no app URL of their own. C-10's Only you is
// `?state=people-empty`; G-05's Error, Discover with its shelves failed, is `?state=ideas-error`; G-20's Mine
// (3 songs + failed Zombie) is `?view=mine&state=mine-seed`. C-22's Take host?, G-01's colour view and G-24's End
// song confirm open on load (`take-host`, `join-colour`, `confirm-endsong`). A phone that resyncs
// after the load is sent the loaded room again (D-32), so each check loads it once.
import { test, expect, type FlowRoom } from '../../world/flow-room';
import { en } from '$lib/copy/en';

async function whileShowing(room: FlowRoom, state: string, check: () => Promise<void>): Promise<void> {
	await room.load('theo', state);
	await check();
}

test('C-10 Only you: people-empty shows the empty card with Show the join code, and Here (1)', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/room/people', host: '/room', tv: '/tv' });
	const page = guest.page;
	await whileShowing(room, 'people-empty', async () => {
		const empty = page.locator('[data-screen="C-10"] [data-region="people-empty"]');
		await expect(empty).toContainText(en.room.people.emptyTitle);
		await expect(page.getByRole('button', { name: en.room.people.showCode })).toBeVisible();
		await expect(page.locator('[data-screen="C-10"]')).toContainText(en.room.people.here(1));
		// DL-BLD-156: the empty room's bar, as nobody is on stage.
		await expect(page.locator('[data-region="nowbar"]')).toContainText(en.nowbar.nobody);
	});
});

test('C-10-AT-10: packed is 14 rows; "Anne-Marie Kowalczyk" wraps with no sideways scroll at 320 × 130 %', async ({
	room
}) => {
	const { guest } = await room.open('packed', { guest: '/room/people', host: '/room', tv: '/tv' });
	const page = guest.page;
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.style.fontSize = '130%'));
	await expect(page.locator('[data-screen="C-10"] [data-person]')).toHaveCount(14);
	const long = page.locator('[data-screen="C-10"] [data-person]').filter({ hasText: 'Anne-Marie Kowalczyk' });
	await expect(long).toBeVisible();
	expect(await long.locator('.chip .name').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("G-05-AT-08: ideas-error is Discover's error line with Try again and what still works, and no shelves", async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.goto('/?at=arrive&state=joined,ideas-error');
	await expect(page.getByRole('status').filter({ hasText: en.discover.error })).toBeVisible();
	await expect(page.getByRole('button', { name: en.state.tryAgain })).toBeVisible();
	await expect(page.locator('[data-shelf]')).toHaveCount(0);
	await expect(page.locator('[data-region="playlists"]')).toHaveCount(0);
});

test('G-20 Mine: mine-seed is Valerie, Total Eclipse of the Heart, Superstition, then Zombie failed', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/line?view=mine', host: '/room', tv: '/tv' });
	const page = guest.page;
	await whileShowing(room, 'mine-seed', async () => {
		const rows = page.locator('[data-view="mine"] li');
		await expect(rows).toHaveCount(4);
		const titles = ['Valerie', 'Total Eclipse of the Heart', 'Superstition', 'Zombie'];
		for (const [i, title] of titles.entries()) await expect(rows.nth(i)).toContainText(title);
		await expect(rows.nth(3)).toContainText(en.line.mineFailed);
	});
});

test('C-22 Take host?: take-host opens the sheet over /room; with host=alex it names Alex', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/room?state=take-host&host=alex', host: '/room', tv: '/tv' });
	const sheet = guest.page.locator('[data-region="take-host"]');
	await expect(sheet).toBeVisible({ timeout: 15_000 });
	await whileShowing(room, 'take-host', async () => {
		await room.load('theo', 'take-host', { host: 'alex' });
		await expect(sheet).toContainText('Alex');
	});
});

test('G-24 End song confirm: singing,confirm-endsong opens the confirm over Singing', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/turn?state=singing,confirm-endsong', host: '/room', tv: '/tv' });
	// The confirm opens the first time the page is on Singing, whichever load brings it.
	await whileShowing(room, 'singing', async () => {
		await expect(guest.page.getByRole('alertdialog', { name: en.confirm.endSong.title })).toBeVisible();
	});
});

test('G-01 Colour view: join-colour opens the colour view, named Sam', async ({ world, browser }) => {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	await page.goto(`/join/${world.code}?at=arrive&state=join-colour`);
	await expect(page.getByRole('heading', { name: en.join.colour.title('Sam') })).toBeVisible({ timeout: 15_000 });
	await context.close();
});
