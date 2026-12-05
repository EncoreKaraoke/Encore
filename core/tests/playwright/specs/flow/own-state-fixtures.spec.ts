// #2840 on an ENCORE_FIXTURES=1 build: prototype states that had no app URL of their own. C-10's Only you is
// `?state=people-empty`; G-20's Mine (3 songs + failed Zombie) is `?view=mine&state=mine-seed`. The fixture room
// reaches open sockets only (D-32), so each check loads it again when a real-room frame resyncs the phone.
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
