// C13 SettingsRow (C-SET-01): a saved value stays shown until the room's own value catches up. The PUT can answer
// before the room's patch arrives over the socket; the row used to drop its value then and show the old one, so a
// quick next tap started from it (a stepper's + lost a step). Here the socket's messages to the phone are held back
// while a C-02 option saves, then let through.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const PAGE = '[data-screen="C-02"]';
const option = (page: Page, row: string, name: string) =>
	page.locator(PAGE).getByRole('group', { name: row }).getByRole('radio', { name });
const settingsOf = async (page: Page) =>
	((await (await page.request.get('/api/room/settings')).json()) as { data: Record<string, unknown> }).data;

/** Holds the socket's messages to this phone while `hold.on`, and sends them in order when it's let go. */
async function gateSocket(page: Page) {
	const hold = { on: false, queue: [] as (string | Buffer)[], send: (_m: string | Buffer) => {} };
	await page.routeWebSocket(/\/ws/, (ws) => {
		const server = ws.connectToServer();
		ws.onMessage((m) => server.send(m));
		hold.send = (m) => ws.send(m);
		server.onMessage((m) => (hold.on ? hold.queue.push(m) : ws.send(m)));
	});
	return {
		close: () => void (hold.on = true),
		open: () => {
			hold.on = false;
			for (const m of hold.queue.splice(0)) hold.send(m);
		}
	};
}

async function openTurns(page: Page): Promise<void> {
	await page.goto('/room/turns');
	await expect(page.getByRole('heading', { level: 1, name: 'Turns' })).toBeVisible();
	await expect(option(page, 'Songs per guest', '3')).toHaveAttribute('aria-checked', 'true');
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('C-SET-01: the saved option stays pressed while the room’s patch is late, and after it lands', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const gate = await gateSocket(sam);
		await openTurns(sam);
		gate.close();
		const put = sam.waitForResponse((r) => r.url().endsWith('/api/room/settings') && r.request().method() === 'PUT');
		await option(sam, 'Songs per guest', '5').click();
		expect((await put).ok()).toBe(true);
		expect((await settingsOf(sam)).songsPerGuest).toBe(5);
		// The PUT has answered and the room's patch hasn't arrived: the row keeps showing what was saved.
		await sam.waitForTimeout(800);
		await expect(option(sam, 'Songs per guest', '5')).toHaveAttribute('aria-checked', 'true');
		await expect(option(sam, 'Songs per guest', '3')).toHaveAttribute('aria-checked', 'false');
		gate.open();
		await expect(option(sam, 'Songs per guest', '5')).toHaveAttribute('aria-checked', 'true');
		await sam.waitForTimeout(500);
		await expect(option(sam, 'Songs per guest', '5')).toHaveAttribute('aria-checked', 'true');
	});

	test('C-SET-01: another phone’s change while the patch is late ends the hold, and the row shows the room’s', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		const gate = await gateSocket(sam);
		await openTurns(sam);
		gate.close();
		const put = sam.waitForResponse((r) => r.url().endsWith('/api/room/settings') && r.request().method() === 'PUT');
		await option(sam, 'Songs per guest', '5').click();
		expect((await put).ok()).toBe(true);
		// Jo changes it again before Sam's phone hears about either change.
		expect((await jo.request.put('/api/room/settings', { data: { patch: { songsPerGuest: null } } })).ok()).toBe(true);
		await expect(option(sam, 'Songs per guest', '5')).toHaveAttribute('aria-checked', 'true');
		gate.open();
		await expect(option(sam, 'Songs per guest', 'No limit')).toHaveAttribute('aria-checked', 'true');
	});
});
