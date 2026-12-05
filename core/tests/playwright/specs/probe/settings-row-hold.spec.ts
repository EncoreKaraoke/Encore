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

/** Holds the socket's messages to this phone (`close`, sent in order on `open`), or loses them (`drop`). */
async function gateSocket(page: Page) {
	const hold = {
		mode: 'pass' as 'pass' | 'hold' | 'drop',
		queue: [] as (string | Buffer)[],
		send: (_m: string | Buffer) => {}
	};
	await page.routeWebSocket(/\/ws/, (ws) => {
		const server = ws.connectToServer();
		ws.onMessage((m) => server.send(m));
		hold.send = (m) => ws.send(m);
		server.onMessage((m) => {
			if (hold.mode === 'hold') hold.queue.push(m);
			else if (hold.mode === 'pass') ws.send(m);
		});
	});
	return {
		close: () => void (hold.mode = 'hold'),
		drop: () => void (hold.mode = 'drop'),
		open: () => {
			hold.mode = 'pass';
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

	test('C-SET-01: when the room’s patch never shows the change (merged with a put-back, or lost), the hold ends in 2.5 s', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		const gate = await gateSocket(sam);
		await openTurns(sam);
		// Sam's phone hears no patch, as when 250 ms coalescing merges "5" and Jo's put-back "3" into one patch that
		// reads 3, the value Sam started from, or when the patch is lost.
		gate.drop();
		const put = sam.waitForResponse((r) => r.url().endsWith('/api/room/settings') && r.request().method() === 'PUT');
		await option(sam, 'Songs per guest', '5').click();
		expect((await put).ok()).toBe(true);
		expect((await jo.request.put('/api/room/settings', { data: { patch: { songsPerGuest: 3 } } })).ok()).toBe(true);
		expect((await settingsOf(sam)).songsPerGuest).toBe(3);
		await expect(option(sam, 'Songs per guest', '5')).toHaveAttribute('aria-checked', 'true');
		// The hold is bounded: the row goes back to the room's value as this phone knows it.
		await expect(option(sam, 'Songs per guest', '3')).toHaveAttribute('aria-checked', 'true', { timeout: 4_000 });
		gate.open();
		await sam.waitForTimeout(500);
		await expect(option(sam, 'Songs per guest', '3')).toHaveAttribute('aria-checked', 'true');
	});
});
