// G-24 slice 1 (You're up) on an ENCORE_FIXTURES=1 build: `?at=theo&state=youre-up` puts Sam's song on stage in its
// intro, and the guest phone (Sam) on `/turn` shows You're up. Start in view at 320 × 130 %, focus and Tab, the count's
// one Start, the duet title, the partner-not-ready form, Move us later waiting for the server, reduced motion, and the
// ignition once per turn.
// The fixture room reaches open sockets only (D-32), and a real-room frame that lands after a load resyncs the phone to
// the real room, so each check runs as one block that loads the state again and starts over when that happens.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';

const UP = '[data-screen="G-24"]';
const QUICK = { timeout: 3_000 };

/** Sam's phone on `/turn` holding the `theo` moment, before any state is loaded. */
async function samOnTurn(room: FlowRoom): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	return guest.page;
}

/** Loads `state` until the turn screen holds, then runs `check`; a resync mid-check starts the block over. */
async function whileShowing(room: FlowRoom, page: Page, state: string, check: () => Promise<void>): Promise<void> {
	await expect(async () => {
		await room.load('theo', state);
		await expect(page.locator('[data-region="turn"]')).toBeVisible(QUICK);
		await check();
	}).toPass({ timeout: 60_000 });
}

test('G-24-AT-01, AT-10: at 320 × 130 % Start is in view; focus starts on the sign; Tab reaches Start', async ({
	room
}) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	const screen = page.locator(UP);
	await whileShowing(room, page, 'youre-up', async () => {
		await expect(screen.getByRole('heading', { level: 1, name: "You're up, Sam!" })).toBeFocused(QUICK);
		await expect(screen.getByText('Key 0 (original) · guide low')).toBeVisible(QUICK);
		const start = screen.getByRole('button', { name: 'Start' });
		await expect(start).toBeInViewport({ ratio: 1, ...QUICK });
		await page.keyboard.press('Tab');
		await expect(start).toBeFocused(QUICK);
	});
});

test('G-24-AT-09: the count shows 5, goes down, and sends one play.resume at 0', async ({ room }) => {
	const page = await samOnTurn(room);
	// Every `cmd` op the page sends, read as it leaves its socket; kept across the reloads below.
	await page.addInitScript(() => {
		const w = window as unknown as { __ops: string[] };
		w.__ops = [];
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (typeof data === 'string' && data.startsWith('{')) {
				const f = JSON.parse(data) as { t?: string; op?: { op?: string } };
				if (f.t === 'cmd' && f.op?.op) w.__ops.push(f.op.op);
			}
			return send.call(this, data);
		};
	});
	await page.clock.install();
	const resumes = () =>
		page.evaluate(() => (window as unknown as { __ops: string[] }).__ops.filter((o) => o === 'play.resume').length);
	const screen = page.locator(UP);
	await expect(async () => {
		// A fresh page each time: the count is kept per turn, so a started one can't be watched from 5 again.
		const opened = page.waitForEvent('websocket');
		await page.reload();
		const ws = await opened;
		await ws.waitForEvent('framereceived', {
			predicate: (f) => typeof f.payload === 'string' && f.payload.includes('"t":"snapshot"'),
			timeout: 10_000
		});
		await room.load('theo', 'youre-up');
		await expect(screen.locator('.reason')).toHaveText('Starts by itself in 5 seconds', QUICK);
		await page.clock.runFor(1_000);
		await expect(screen.locator('.reason b')).toHaveText('4', QUICK);
		await page.clock.runFor(4_000);
		await expect.poll(resumes, QUICK).toBe(1);
		await page.clock.runFor(3_000);
		expect(await resumes()).toBe(1);
	}).toPass({ timeout: 90_000 });
});

test('G-24-AT-14: a duet names both singers', async ({ room }) => {
	const page = await samOnTurn(room);
	await whileShowing(room, page, 'youre-up-duet', async () => {
		await expect(page.locator(UP).getByRole('heading', { level: 1 })).toHaveText("You're up, Sam and Priya!", QUICK);
	});
});

test('G-24-AT-08: partner not ready asks Sing it solo or Move us later, with no count and no bloom', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator('[data-turn-screen="partner"]');
	await whileShowing(room, page, 'partner-missing', async () => {
		await expect(screen.getByText("Priya isn't ready.")).toBeVisible(QUICK);
		await expect(screen.getByRole('button', { name: 'Sing it solo' })).toBeVisible(QUICK);
		await expect(screen.getByRole('button', { name: 'Move us later' })).toBeVisible(QUICK);
		await expect(screen.getByText(/Starts by itself/)).toHaveCount(0, QUICK);
		await expect(screen.locator('[data-region="turn-bloom"]')).toHaveCount(0, QUICK);
	});
});

test('G-24 §6: Move us later is not optimistic: refused (the real room has no such turn), the plate stays and Sam stays on /turn', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const moved = page.getByText('Moved your duet back one turn. You keep it together.');
	await whileShowing(room, page, 'partner-missing', async () => {
		await page.locator('[data-turn-screen="partner"]').getByRole('button', { name: 'Move us later' }).click(QUICK);
		await page.waitForTimeout(1_000);
		expect(new URL(page.url()).pathname).toBe('/turn');
		await expect(moved).toHaveCount(0, QUICK);
	});
});

test('G-24-AT-11: with reduced motion nothing on You’re up is running', async ({ room }) => {
	const page = await samOnTurn(room);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await whileShowing(room, page, 'youre-up', async () => {
		await expect(page.locator(UP)).toBeVisible(QUICK);
		await expect(page.locator(`${UP} .ignite`)).toHaveCount(0, QUICK);
		const running = await page.evaluate(() => {
			const finite = (a: Animation) => a.effect?.getTiming().iterations !== Infinity;
			return document.getAnimations().filter((a) => a.playState === 'running' && finite(a)).length;
		});
		expect(running).toBe(0);
	});
});

test('G-24 §9: the ignition runs under the youre-up exception, once per turn: not again when the screen comes back', async ({
	room
}) => {
	const page = await samOnTurn(room);
	await whileShowing(room, page, 'youre-up', async () => {
		await expect(page.locator(`${UP} [data-motion-exception="youre-up"]`)).toHaveCount(1, QUICK);
		// The first showing marks the turn as ignited on this phone (the load may have shown it more than once already).
		expect(await page.evaluate(() => sessionStorage.getItem('enc-ignited:turn-sam-valerie'))).toBe('1');
	});
	// Away (the real room's stand-in) and back to the same turn: no second ignition.
	await room.load('theo');
	await whileShowing(room, page, 'youre-up', async () => {
		await expect(page.locator(`${UP} .ignite`)).toHaveCount(0, QUICK);
	});
});
