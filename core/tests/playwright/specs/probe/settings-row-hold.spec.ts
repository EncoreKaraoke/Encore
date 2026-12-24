// C13 SettingsRow (C-SET-01): a saved value stays shown until the room's own value catches up. The PUT can answer
// before the room's patch arrives over the socket; the row used to drop its value then and show the old one, so a
// quick next tap started from it (a stepper's + lost a step). Here the socket's messages to the phone are held back
// while the Songs in queue stepper saves, then let through. ENC-NGSET-003 moved that stepper to Room settings' Tonight.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const PAGE = '[data-region="room-settings"]';
const ROW = 'Songs in queue';
const shown = (page: Page) => page.locator(PAGE).getByRole('group', { name: ROW }).locator('output');
const fewer = (page: Page) =>
	page.locator(PAGE).getByRole('group', { name: ROW }).getByRole('button', { name: 'Fewer songs in queue' });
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
	await page.goto('/room');
	await expect(page.getByRole('heading', { level: 1, name: en.room.hub.title })).toBeVisible();
	await expect(shown(page)).toHaveText('10');
}

const putOf = (page: Page) =>
	page.waitForResponse((r) => r.url().endsWith('/api/room/settings') && r.request().method() === 'PUT');

test.describe('previewed', () => {
	test('C-SET-01: the saved value stays shown while the room’s patch is late, and after it lands', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const gate = await gateSocket(sam);
		await openTurns(sam);
		gate.close();
		const put = putOf(sam);
		await fewer(sam).click();
		expect((await put).ok()).toBe(true);
		expect((await settingsOf(sam)).songsPerGuest).toBe(9);
		// The PUT has answered and the room's patch hasn't arrived: the row keeps showing what was saved.
		await sam.waitForTimeout(800);
		await expect(shown(sam)).toHaveText('9');
		gate.open();
		await expect(shown(sam)).toHaveText('9');
		await sam.waitForTimeout(500);
		await expect(shown(sam)).toHaveText('9');
	});

	test('C-SET-01: another phone’s change while the patch is late ends the hold, and the row shows the room’s', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		const gate = await gateSocket(sam);
		await openTurns(sam);
		gate.close();
		const put = putOf(sam);
		await fewer(sam).click();
		expect((await put).ok()).toBe(true);
		// Jo changes it again before Sam's phone hears about either change.
		expect((await jo.request.put('/api/room/settings', { data: { patch: { songsPerGuest: 7 } } })).ok()).toBe(true);
		await expect(shown(sam)).toHaveText('9');
		gate.open();
		await expect(shown(sam)).toHaveText('7');
	});

	test('C-SET-01: when the room’s patch never shows the change (merged with a put-back, or lost), the hold ends in 2.5 s', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		const gate = await gateSocket(sam);
		await openTurns(sam);
		// Sam's phone hears no patch, as when 250 ms coalescing merges "9" and Jo's put-back "10" into one patch that
		// reads 10, the value Sam started from, or when the patch is lost.
		gate.drop();
		const put = putOf(sam);
		await fewer(sam).click();
		expect((await put).ok()).toBe(true);
		expect((await jo.request.put('/api/room/settings', { data: { patch: { songsPerGuest: 10 } } })).ok()).toBe(true);
		expect((await settingsOf(sam)).songsPerGuest).toBe(10);
		await expect(shown(sam)).toHaveText('9');
		// The hold is bounded: the row goes back to the room's value as this phone knows it.
		await expect(shown(sam)).toHaveText('10', { timeout: 4_000 });
		gate.open();
		await sam.waitForTimeout(500);
		await expect(shown(sam)).toHaveText('10');
	});
});
