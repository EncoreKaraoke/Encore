// G-24 slice 2 (Singing) on an ENCORE_FIXTURES=1 build: `?at=theo&state=singing` puts Sam's song on stage a minute in,
// and Sam's phone on `/turn` shows Singing. The controls in view at 320 × 130 %, End song's confirm (focus, Escape, End
// my song sends `play.end-mine`), Restart's inline confirm, the time, no lyrics, and the report sheet.
// The fixture room reaches open sockets only (D-32), and a real-room frame that lands after a load resyncs the phone to
// the real room, so each check runs as one block that loads the state again and starts over when that happens.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';

const SINGING = '[data-turn-screen="singing"]';
const QUICK = { timeout: 3_000 };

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

/** Loads `state` and runs `check` on it, starting over when the phone was resynced to the real room. */
async function whileSinging(room: FlowRoom, page: Page, check: () => Promise<void>, state = 'singing'): Promise<void> {
	await expect(async () => {
		await room.load('theo', state);
		await expect(page.locator(SINGING)).toBeVisible(QUICK);
		await check();
	}).toPass({ timeout: 60_000 });
}

test('G-24-AT-02: at 320 × 130 % End song and Restart are in view; the tag, the time and no lyrics show', async ({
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
			await expect(screen.getByText("You're singing")).toBeVisible(QUICK);
			// The Now bar's pill alone, no tabs: the bar drops them while you sing (G-18 R10).
			await expect(page.locator('[data-region="nowbar"]')).toHaveCount(1, QUICK);
			await expect(page.locator('[data-region="nav"]')).toHaveCount(0, QUICK);
			await expect(screen.getByRole('button', { name: 'End your song early' })).toBeInViewport({ ratio: 1, ...QUICK });
			await expect(screen.getByRole('button', { name: 'Restart' })).toBeInViewport({ ratio: 1, ...QUICK });
			await expect(screen.locator('[data-region="turn-progress"] .time span').first()).toHaveText(/^1:0\d$/, QUICK);
			// `singing` alone serves the TV's lyrics; T-04/nolyrics is the song without them.
			await expect(screen.getByText('No lyrics for this one. Sing your heart out')).toBeVisible(QUICK);
		},
		'singing,T-04/nolyrics'
	);
});

test('G-24-AT-10: End song opens the confirm on its title; Escape closes it back on End song; End my song sends play.end-mine', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const ops = await watchOps(page);
	const end = page.locator(SINGING).getByRole('button', { name: 'End your song early' });
	const dialog = page.getByRole('alertdialog');
	await whileSinging(room, page, async () => {
		// A retry starts clean: a confirm a failed attempt left open closes first.
		if (await dialog.count()) await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0, QUICK);
		await end.click(QUICK);
		await expect(dialog.getByRole('heading', { name: 'End your song early?' })).toBeFocused(QUICK);
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0, QUICK);
		await expect(end).toBeFocused(QUICK);
		await end.click(QUICK);
		await page.getByRole('button', { name: 'End my song' }).click(QUICK);
		await expect.poll(async () => (await ops()).includes('play.end-mine'), QUICK).toBe(true);
	});
});

test('G-24 §6: Restart asks in place; Keep going puts the row back with focus on Restart', async ({ room }) => {
	const page = await samOnTurn(room);
	const screen = page.locator(SINGING);
	await whileSinging(room, page, async () => {
		await screen.getByRole('button', { name: 'Restart' }).click(QUICK);
		await expect(screen.getByText('Start Valerie again from the top?')).toBeVisible(QUICK);
		await expect(screen.getByRole('button', { name: 'Restart' })).toBeFocused(QUICK);
		await screen.getByRole('button', { name: 'Keep going' }).click(QUICK);
		await expect(screen.getByText('Start Valerie again from the top?')).toHaveCount(0, QUICK);
		await expect(screen.getByRole('button', { name: 'Restart' })).toBeFocused(QUICK);
	});
});

test('G-24 §6: confirming Restart puts focus back on Restart; its toast waits for the server, so a refusal shows none', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator(SINGING);
	await whileSinging(room, page, async () => {
		await screen.getByRole('button', { name: 'Restart' }).click(QUICK);
		// The ask's own Restart (focused on open), then back on the row's.
		await page.keyboard.press('Enter');
		await expect(screen.getByText('Start Valerie again from the top?')).toHaveCount(0, QUICK);
		await expect(screen.getByRole('button', { name: 'Restart' })).toBeFocused(QUICK);
		// The real room has no such turn on stage, so the server refuses it: no "Restarted" toast.
		await page.waitForTimeout(1_000);
		await expect(page.getByText(/Restarted Valerie/)).toHaveCount(0, QUICK);
	});
});

test('G-24 §6: Report a lyrics problem opens its sheet over /turn, and Back closes it', async ({ room }) => {
	const page = await samOnTurn(room);
	const sheet = page.getByRole('dialog', { name: 'Report a lyrics problem' });
	await whileSinging(room, page, async () => {
		if (await sheet.count()) await page.goBack();
		await page.locator(SINGING).getByRole('button', { name: 'Report a lyrics problem' }).click(QUICK);
		await expect(sheet).toBeVisible(QUICK);
		expect(new URL(page.url()).pathname).toBe('/turn');
	});
	await page.goBack();
	await expect(sheet).toHaveCount(0);
	expect(new URL(page.url()).pathname).toBe('/turn');
});

test('G-35: Bigger lyrics on my phone sets the singing line at 1.35 times its size', async ({ room }) => {
	const page = await samOnTurn(room);
	// The lyric line itself: it replaces the "no lyrics" line once the words arrive, so measure only after it's there.
	const line = page.locator(`${SINGING} [data-region="turn-lyrics"] .line[data-mask="lyric"]`);
	const size = async () => {
		await expect(line).toBeVisible(QUICK);
		return line.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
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
		await expect(page.locator(`${SINGING} [data-region="turn-lyrics"]`)).toHaveClass(/\bbig\b/, QUICK);
		expect((await size()) / normal).toBeCloseTo(1.35, 2);
	});
});
