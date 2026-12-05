// C-02 Turns on an ENCORE_FIXTURES=1 build (#2617): `savefail=1` makes every room settings save fail while that room is
// served, so a change says Couldn't save with Try again and the old option stays pressed (C-02-AT-06). The fixture
// room reaches open sockets only (D-32), so the check loads it again and starts over when a real-room frame resyncs
// the phone (as sing-together-fixture.spec.ts does).
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';

const PAGE = '[data-screen="C-02"]';
const QUICK = { timeout: 3_000 };
const SKIP = 'Who can skip a song';
const option = (page: Page, name: string) =>
	page.locator(PAGE).getByRole('group', { name: SKIP }).getByRole('radio', { name });
const skipRow = (page: Page) => page.locator(PAGE).locator('.setr', { has: page.getByRole('group', { name: SKIP }) });

async function whileShowing(room: FlowRoom, check: () => Promise<void>): Promise<void> {
	await expect(async () => {
		await room.load('theo', undefined, { savefail: '1' });
		await check();
	}).toPass({ timeout: 60_000 });
}

test("C-02-AT-06: with savefail=1, Only the singer says Couldn't save with Try again, and Anyone stays pressed", async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/room/turns?savefail=1', host: '/room', tv: '/tv' });
	const page = guest.page;
	const puts: string[] = [];
	page.on(
		'response',
		(r) => r.url().endsWith('/api/room/settings') && r.request().method() === 'PUT' && puts.push(String(r.status()))
	);
	await whileShowing(room, async () => {
		puts.length = 0;
		await expect(option(page, 'Anyone')).toHaveAttribute('aria-checked', 'true', QUICK);
		await option(page, 'Only the singer').click(QUICK);
		const alert = skipRow(page).getByRole('alert');
		await expect(alert).toContainText("Couldn't save", QUICK);
		await expect(option(page, 'Anyone')).toHaveAttribute('aria-checked', 'true', QUICK);
		await expect(option(page, 'Only the singer')).toHaveAttribute('aria-checked', 'false', QUICK);
		// Try again sends the change once more, and it fails the same way.
		await alert.getByRole('button', { name: 'Try again' }).click(QUICK);
		await expect.poll(() => puts, QUICK).toEqual(['500', '500']);
		await expect(skipRow(page).getByRole('alert')).toContainText("Couldn't save", QUICK);
		await expect(option(page, 'Anyone')).toHaveAttribute('aria-checked', 'true', QUICK);
	});
});
