// #2840 on an ENCORE_FIXTURES=1 build: prototype states that had no app URL of their own. C-10's Only you is
// `?state=people-empty`; G-20's Mine (3 songs + failed Zombie) is `?view=mine&state=mine-seed`. C-22's Take host?,
// G-01's colour view and G-24's End song confirm open on load (`take-host`, `join-colour`, `confirm-endsong`). The
// fixture room reaches open sockets only (D-32), so each check loads it again when a real-room frame resyncs the phone.
import { test, expect, type FlowRoom } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const QUICK = { timeout: 3_000 };

async function whileShowing(room: FlowRoom, state: string, check: () => Promise<void>): Promise<void> {
	await expect(async () => {
		await room.load('theo', state);
		await check();
	}).toPass({ timeout: 60_000 });
}

test('C-10 Only you: people-empty shows the empty card with Show the join code, and Here (1)', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/room/people', host: '/room', tv: '/tv' });
	const page = guest.page;
	await whileShowing(room, 'people-empty', async () => {
		const empty = page.locator('[data-screen="C-10"] [data-region="people-empty"]');
		await expect(empty).toContainText(en.room.people.emptyTitle, QUICK);
		await expect(page.getByRole('button', { name: en.room.people.showCode })).toBeVisible(QUICK);
		await expect(page.locator('[data-screen="C-10"]')).toContainText(en.room.people.here(1), QUICK);
	});
});

test('G-20 Mine: mine-seed is Valerie, Total Eclipse of the Heart, Superstition, then Zombie failed', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/line?view=mine', host: '/room', tv: '/tv' });
	const page = guest.page;
	await whileShowing(room, 'mine-seed', async () => {
		const rows = page.locator('[data-view="mine"] li');
		await expect(rows).toHaveCount(4, QUICK);
		const titles = ['Valerie', 'Total Eclipse of the Heart', 'Superstition', 'Zombie'];
		for (const [i, title] of titles.entries()) await expect(rows.nth(i)).toContainText(title, QUICK);
		await expect(rows.nth(3)).toContainText(en.line.mineFailed, QUICK);
	});
});

test('C-22 Take host?: take-host opens the sheet over /room; with host=alex it names Alex', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/room?state=take-host&host=alex', host: '/room', tv: '/tv' });
	const sheet = guest.page.locator('[data-region="take-host"]');
	await expect(sheet).toBeVisible({ timeout: 15_000 });
	await whileShowing(room, 'take-host', async () => {
		await room.load('theo', 'take-host', { host: 'alex' });
		await expect(sheet).toContainText('Alex', QUICK);
	});
});

test('G-24 End song confirm: singing,confirm-endsong opens the confirm over Singing', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/turn?state=singing,confirm-endsong', host: '/room', tv: '/tv' });
	// The confirm opens the first time the page is on Singing, whichever load brings it.
	await whileShowing(room, 'singing', async () => {
		await expect(guest.page.getByRole('alertdialog', { name: en.confirm.endSong.title })).toBeVisible(QUICK);
	});
});

test('G-01 Colour view: join-colour opens the colour view, named Sam', async ({ world, browser }) => {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	await page.goto(`/join/${world.code}?at=arrive&state=join-colour`);
	await expect(page.getByRole('heading', { name: en.join.colour.title('Sam') })).toBeVisible({ timeout: 15_000 });
	await context.close();
});
