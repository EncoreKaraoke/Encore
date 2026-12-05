// G-25 Song didn't play on an ENCORE_FIXTURES=1 build: `?at=theo&state=failed` puts Sam's Valerie on stage, failed,
// so Sam's phone on `/turn` shows Song didn't play. The plate, Sing Jolene instead, Pick another song (Discover in
// swap mode, pushed), the yielded turn, 320 × 130 %, keyboard, offline, and no motion.
// The fixture room reaches open sockets only (D-32), and a real-room frame that lands after a load resyncs the phone to
// the real room, so each check runs as one block that loads the state again and starts over when that happens.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';

const FAILED = '[data-turn-screen="failed"]';
const QUICK = { timeout: 3_000 };

/** Sam's phone on `/turn`, every `cmd` op it sends recorded as it leaves its socket (kept across reloads). */
async function samOnTurn(room: FlowRoom): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	await guest.page.addInitScript(() => {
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
	await guest.page.reload();
	return guest.page;
}
const ops = (page: Page) => page.evaluate(() => (window as unknown as { __ops: string[] }).__ops);

async function whileFailed(room: FlowRoom, page: Page, state: string, check: () => Promise<void>): Promise<void> {
	await expect(async () => {
		await room.load('theo', state);
		await expect(page.locator(FAILED)).toBeVisible(QUICK);
		await check();
	}).toPass({ timeout: 60_000 });
}

test('G-25-AT-05: Hold on, Sam; the plate reads as the server wrote it and names Ruth; Pick another song; no bloom', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator(FAILED);
	await whileFailed(room, page, 'failed', async () => {
		await expect(screen.getByRole('heading', { level: 1 })).toHaveText('Hold on, Sam', QUICK);
		const plate = screen.getByRole('alert');
		await expect(plate).toHaveText(
			"Your song couldn’t play. Pick another, you keep your spot. Ruth, the box's admin, was told.",
			QUICK
		);
		await expect(plate.locator('b')).toHaveText('Your song couldn’t play.', QUICK);
		await expect(screen.getByRole('button', { name: 'Pick another song' })).toBeVisible(QUICK);
		await expect(screen.getByRole('button', { name: 'Try this one again' })).toBeVisible(QUICK);
		await expect(page.locator('[data-region="turn-bloom"]')).toHaveCount(0, QUICK);
	});
});

test('G-25-AT-06: with Jolene ready, Sing Jolene instead sends one line.swap', async ({ room }) => {
	const page = await samOnTurn(room);
	const screen = page.locator(FAILED);
	await whileFailed(room, page, 'failed-has-next', async () => {
		await page.evaluate(() => ((window as unknown as { __ops: string[] }).__ops = []));
		await screen.getByRole('button', { name: 'Sing Jolene instead' }).click(QUICK);
		await expect.poll(() => ops(page), QUICK).toEqual(['line.swap']);
	});
});

test('G-25 §6: Pick another song pushes Discover in swap mode, and Back returns to the turn', async ({ room }) => {
	const page = await samOnTurn(room);
	await whileFailed(room, page, 'failed', async () => {
		await page.locator(FAILED).getByRole('button', { name: 'Pick another song' }).click(QUICK);
		await page.waitForURL((u) => u.pathname === '/discover', { timeout: 15_000 });
		await expect(page.getByText('Pick a song to swap in')).toBeVisible(QUICK);
		await page.goBack();
		await page.waitForURL((u) => u.pathname === '/turn', { timeout: 15_000 });
	});
});

test('G-25 §5: a turn yielded while picking (still first in the line) shows the same screen', async ({ room }) => {
	const page = await samOnTurn(room);
	await whileFailed(room, page, 'failed-yielded', async () => {
		await expect(page.locator(FAILED).getByRole('heading', { level: 1 })).toHaveText('Hold on, Sam', QUICK);
	});
});

test('G-25-AT-01: at 320 × 130 % Pick another song and Try this one again are in view', async ({ room }) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	const screen = page.locator(FAILED);
	await whileFailed(room, page, 'failed', async () => {
		await expect(screen.getByRole('button', { name: 'Pick another song' })).toBeInViewport({ ratio: 1, ...QUICK });
		await expect(screen.getByRole('button', { name: 'Try this one again' })).toBeInViewport({ ratio: 1, ...QUICK });
	});
});

test('G-25-AT-07: focus on the h1; Tab → the primary → Try this one again; Try sends turn.retry', async ({ room }) => {
	const page = await samOnTurn(room);
	const screen = page.locator(FAILED);
	await whileFailed(room, page, 'failed-has-next', async () => {
		await screen.getByRole('heading', { level: 1 }).focus();
		await page.keyboard.press('Tab');
		await expect(screen.getByRole('button', { name: 'Sing Jolene instead' })).toBeFocused(QUICK);
		await page.keyboard.press('Tab');
		const retry = screen.getByRole('button', { name: 'Try this one again' });
		await expect(retry).toBeFocused(QUICK);
		await page.evaluate(() => ((window as unknown as { __ops: string[] }).__ops = []));
		await page.keyboard.press('Enter');
		await expect.poll(() => ops(page), QUICK).toContain('turn.retry');
		await expect(screen.getByRole('alert')).toHaveCount(1, QUICK);
	});
});

test('G-25-AT-09: offline, Sing … instead and Try this one again wait, the reason said once; Pick another song works', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator(FAILED);
	const reason = screen.getByText("Changes wait until you're back.");
	await whileFailed(room, page, 'failed-has-next', async () => {
		await page.context().setOffline(true);
		try {
			await expect(reason).toHaveCount(1, { timeout: 10_000 });
			const id = await reason.getAttribute('id');
			await expect(screen.getByRole('button', { name: 'Sing Jolene instead' })).toBeDisabled(QUICK);
			const retry = screen.getByRole('button', { name: 'Try this one again' });
			await expect(retry).toBeDisabled(QUICK);
			await expect(retry).toHaveAttribute('aria-describedby', id!, QUICK);
		} finally {
			await page.context().setOffline(false);
		}
	});
	await whileFailed(room, page, 'failed', async () => {
		await page.context().setOffline(true);
		try {
			await expect(screen.getByRole('button', { name: 'Pick another song' })).toBeEnabled({ timeout: 10_000 });
			await expect(reason).toHaveCount(1, QUICK);
		} finally {
			await page.context().setOffline(false);
		}
	});
});

test('G-25-AT-08: nothing animates', async ({ room }) => {
	const page = await samOnTurn(room);
	await whileFailed(room, page, 'failed', async () => {
		const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
		expect(running).toBe(0);
	});
});
