// G-24 slice 2 (Singing) on an ENCORE_FIXTURES=1 build: `?at=theo&state=singing` puts Sam's song on stage a minute in,
// and Sam's phone on `/turn` shows Singing. The controls in view at 320 × 130 %, End song's confirm (focus, Escape, End
// my song sends `play.end-mine`), Restart's inline confirm, the time, no lyrics, and the report sheet.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';

const SINGING = '[data-turn-screen="singing"]';

/** Every `cmd` op the page sends from now on, read off the page's socket as it leaves (no reload needed). */
async function watchOps(page: Page): Promise<() => Promise<string[]>> {
	await page.evaluate(() => {
		const w = window as unknown as { __ops: string[]; __sendHooked?: boolean };
		w.__ops = [];
		if (w.__sendHooked) return;
		w.__sendHooked = true;
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (typeof data === 'string' && data.startsWith('{')) {
				const f = JSON.parse(data) as { t?: string; op?: { op?: string } };
				if (f.t === 'cmd' && f.op?.op) w.__ops.push(f.op.op);
			}
			return send.call(this, data);
		};
	});
	return () => page.evaluate(() => (window as unknown as { __ops: string[] }).__ops);
}

/** Sam's phone on `/turn` holding the `theo` moment, before any state is loaded. */
async function samOnTurn(room: FlowRoom): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	return guest.page;
}

/** Loads `state` and runs `check` on it. */
async function whileSinging(room: FlowRoom, page: Page, check: () => Promise<void>, state = 'singing'): Promise<void> {
	await room.load('theo', state);
	await expect(page.locator(SINGING)).toBeVisible();
	await check();
}

test('G-24-AT-02: at 320 × 130 % End song and Restart are in view; the heading, the time and no lyrics show', async ({
	room
}) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	const screen = page.locator(SINGING);
	await whileSinging(
		room,
		page,
		async () => {
			// #5195: "You're singing" is the heading, read but not drawn.
			await expect(screen.getByRole('heading', { level: 1, name: "You're singing" })).toHaveCount(1);
			await expect(screen.locator('[data-region="turn-top"] .tag')).toHaveCount(0);
			// Singing is full screen: no Now bar, no tabs (the dock is On deck's and Waiting's, G-18 R10).
			await expect(page.locator('[data-region="nowbar"], [data-region="nav"]')).toHaveCount(0);
			await expect(screen.getByRole('button', { name: 'End song', exact: true })).toBeInViewport({ ratio: 1 });
			await expect(screen.getByRole('button', { name: 'Restart' })).toBeInViewport({ ratio: 1 });
			await expect(screen.locator('[data-region="turn-progress"] .time span').first()).toHaveText(/^1:0\d$/);
			// `singing` alone serves the TV's lyrics; T-04/nolyrics is the song without them.
			await expect(screen.getByText('No lyrics for this one. Sing your heart out')).toBeVisible();
		},
		'singing,T-04/nolyrics'
	);
});

test('G-24-AT-10: End song opens the confirm on its title; Escape closes it back on End song; End my song sends play.end-mine', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const ops = await watchOps(page);
	const end = page.locator(SINGING).getByRole('button', { name: 'End song', exact: true });
	const dialog = page.getByRole('alertdialog');
	await whileSinging(room, page, async () => {
		// A retry starts clean: a confirm a failed attempt left open closes first.
		if (await dialog.count()) await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		await end.click();
		await expect(dialog.getByRole('heading', { name: 'End your song early?' })).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		await expect(end).toBeFocused();
		await end.click();
		await page.getByRole('button', { name: 'End my song' }).click();
		await expect.poll(async () => (await ops()).includes('play.end-mine')).toBe(true);
	});
});

test('G-24 §6: Restart asks in place; Keep going puts the row back with focus on Restart', async ({ room }) => {
	const page = await samOnTurn(room);
	const screen = page.locator(SINGING);
	await whileSinging(room, page, async () => {
		await screen.getByRole('button', { name: 'Restart' }).click();
		await expect(screen.getByText('Start Valerie again from the top?')).toBeVisible();
		await expect(screen.getByRole('button', { name: 'Restart' })).toBeFocused();
		await screen.getByRole('button', { name: 'Keep going' }).click();
		await expect(screen.getByText('Start Valerie again from the top?')).toHaveCount(0);
		await expect(screen.getByRole('button', { name: 'Restart' })).toBeFocused();
	});
});

test('G-24 §6: confirming Restart puts focus back on Restart; its toast waits for the server, so a refusal shows none', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator(SINGING);
	await whileSinging(room, page, async () => {
		await screen.getByRole('button', { name: 'Restart' }).click();
		// The ask's own Restart (focused on open), then back on the row's.
		await page.keyboard.press('Enter');
		await expect(screen.getByText('Start Valerie again from the top?')).toHaveCount(0);
		await expect(screen.getByRole('button', { name: 'Restart' })).toBeFocused();
		// The real room has no such turn on stage, so the server refuses it: no "Restarted" toast.
		await page.waitForTimeout(1_000);
		await expect(page.getByText(/Restarted Valerie/)).toHaveCount(0);
	});
});

test('G-24 §6: Report a lyrics problem opens its sheet over /turn, and Back closes it', async ({ room }) => {
	const page = await samOnTurn(room);
	const sheet = page.getByRole('dialog', { name: 'Report a lyrics problem' });
	await whileSinging(room, page, async () => {
		if (await sheet.count()) await page.goBack();
		// #5495: Report lyrics waits in the head's ⋯ menu.
		await page
			.locator(SINGING)
			.getByRole('button', { name: /^More for / })
			.click();
		await page.locator(SINGING).getByRole('menuitem', { name: 'Report lyrics' }).click();
		await expect(sheet).toBeVisible();
		expect(new URL(page.url()).pathname).toBe('/turn');
	});
	await page.goBack();
	await expect(sheet).toHaveCount(0);
	expect(new URL(page.url()).pathname).toBe('/turn');
});

test('G-35: Bigger lyrics sets the singing line at 1.35 times its size', async ({ room }) => {
	const page = await samOnTurn(room);
	// The lyric line itself, measured once it holds a line's words, and only as a size the page laid out (NaN otherwise).
	const line = page.locator(`${SINGING} [data-region="turn-lyrics"] .line[data-mask="lyric"]`);
	const size = async () => {
		await expect(line).toHaveText(/\S/);
		let px = NaN;
		await expect
			.poll(async () => (px = await line.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))))
			.toBeGreaterThan(0);
		return px;
	};
	let normal = 0;
	await whileSinging(room, page, async () => {
		normal = await size();
	});
	// G-35's switch writes this phone's device store; the singing screen reads it.
	await page.evaluate(() => {
		const d = JSON.parse(localStorage.getItem('enc-device') ?? '{}') as Record<string, unknown>;
		localStorage.setItem('enc-device', JSON.stringify({ ...d, v: 1, bigLyrics: true }));
	});
	await page.reload();
	await whileSinging(room, page, async () => {
		await expect(page.locator(`${SINGING} [data-region="turn-lyrics"]`)).toHaveClass(/\bbig\b/);
		expect((await size()) / normal).toBeCloseTo(1.35, 2);
	});
});

test('#5234: before the first cheer the cheers row says nothing but keeps its height, so the controls hold still', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	const page = guest.page;
	// The fixture's room has cheered already, so the row is filled; emptied in place, it must hold its box.
	await room.load('theo', 'singing');
	const line = page.locator(`${SINGING} [data-region="turn-cheers"]`);
	await expect(line).toContainText('cheered');
	const filled = (await line.boundingBox())!.height;
	const report = page.locator(`${SINGING} [data-region="turn-controls"]`);
	const before = (await report.boundingBox())!.y;
	await line.evaluate((el) => el.replaceChildren());
	await expect(line).toHaveText('');
	expect((await line.boundingBox())!.height).toBeCloseTo(filled, 0);
	expect((await report.boundingBox())!.y).toBeCloseTo(before, 0);
});

test('G-24-AT-15: under a cheer wave the cheers line reads "{n} people cheered · X and Y just now", n only the people here who aren’t singing', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	const page = guest.page;
	// TVS-40 `reactions=30`: a second's 30 bursts from the people here who aren't singing, sent each second.
	await room.load('theo', 'singing', { reactions: '30' });
	const line = page.locator(`${SINGING} [data-region="turn-cheers"]`);
	// shortcut: the fixture sends the wave as one delta a second, so the ≤ 4 updates a second (the coalescer's 250 ms
	// batches) can't be counted here; a probe that replays 30 deltas in a second would.
	await expect(line).toContainText('people cheered');
	const text = (await line.textContent()) ?? '';
	const m = /(\d+) people cheered\s*·?\s*(\S+) and (\S+) just now/.exec(text);
	expect(m, text).not.toBeNull();
	// Sam is the one singing; everyone else here may cheer.
	const here = guest.room()!.people.filter((p) => p.here && p.firstName !== 'Sam').length;
	expect(Number(m![1])).toBeGreaterThan(0);
	expect(Number(m![1])).toBeLessThanOrEqual(here);
});
