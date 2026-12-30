// G-25 Song didn't play on an ENCORE_FIXTURES=1 build: `?at=theo&state=failed` puts Sam's Valerie on stage, failed,
// so Sam's phone on `/turn` shows Song didn't play. The plate, Sing Jolene instead, Pick another song (Discover in
// swap mode, pushed), the yielded turn, 320 px, keyboard, offline, and no motion.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';
import { expectOfflineTap } from '../../world/toast';

const FAILED = '[data-turn-screen="failed"]';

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
	await room.load('theo', state);
	await expect(page.locator(FAILED)).toBeVisible();
	await check();
}

test('G-25-AT-05 (R5-33): Hold on, Sam; the plate says only that it couldn’t play and you keep your spot; Pick another song; no bloom', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator(FAILED);
	await whileFailed(room, page, 'failed', async () => {
		await expect(screen.getByRole('heading', { level: 1 })).toHaveText('Hold on, Sam');
		const plate = screen.getByRole('alert');
		await expect(plate).toHaveText('Your song couldn’t play. You keep your spot.');
		await expect(plate.locator('b')).toHaveText('Your song couldn’t play.');
		await expect(screen.getByRole('button', { name: 'Pick another song' })).toBeVisible();
		await expect(screen.getByRole('button', { name: 'Try this one again' })).toBeVisible();
		await expect(page.locator('[data-region="turn-bloom"]')).toHaveCount(0);
	});
});

test('G-25-AT-06: with Jolene ready, Sing Jolene instead sends one line.swap; on the echo it plays at once, with no new count', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator(FAILED);
	await whileFailed(room, page, 'failed-has-next', async () => {
		await page.evaluate(() => ((window as unknown as { __ops: string[] }).__ops = []));
		await screen.getByRole('button', { name: 'Sing Jolene instead' }).click();
		// One swap, which takes the later Jolene turn out with it: no separate remove (#5327, #5439).
		await expect.poll(async () => (await ops(page)).filter((o) => o === 'line.swap')).toEqual(['line.swap']);
		expect(await ops(page)).not.toContain('line.remove');
	});
	// The fixture's stand-in for the server's echo: the same turn playing (the server half, the swap starting in the
	// failed turn with no intro, is failed-song.test.ts's). Singing comes straight from G-25, never You're up's count.
	await page.evaluate(() => {
		const w = window as unknown as { __up: number };
		w.__up = 0;
		new MutationObserver(() => {
			if (document.querySelector('[data-turn-screen="up"]')) w.__up++;
		}).observe(document.body, { subtree: true, childList: true });
	});
	await room.load('theo', 'singing');
	await expect(page.locator('[data-turn-screen="singing"]')).toBeVisible();
	expect(await page.evaluate(() => (window as unknown as { __up: number }).__up)).toBe(0);
	expect(new URL(page.url()).pathname).toBe('/turn');
});

test('G-25 §6: Pick another song pushes Discover in swap mode, and Back returns to the turn', async ({ room }) => {
	const page = await samOnTurn(room);
	await whileFailed(room, page, 'failed', async () => {
		await page.locator(FAILED).getByRole('button', { name: 'Pick another song' }).click();
		await page.waitForURL((u) => u.pathname === '/', { timeout: 15_000 });
		// The swap line says it once (ENC-NGRM-003); no toast repeats it (less text).
		await expect(page.locator('[data-region="swap-plate"]')).toContainText('Pick a ready song · spot kept');
		await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
		await page.goBack();
		await page.waitForURL((u) => u.pathname === '/turn', { timeout: 15_000 });
	});
});

for (const [w, h] of [
	[390, 844],
	[360, 780]
] as const)
	test(`ENC-NGRM-003: the turn swap's line at ${w} px matches its baseline`, async ({ room }) => {
		const page = await samOnTurn(room);
		await page.setViewportSize({ width: w, height: h });
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await whileFailed(room, page, 'failed', async () => {
			await page.locator(FAILED).getByRole('button', { name: 'Pick another song' }).click();
			await page.waitForURL((u) => u.pathname === '/', { timeout: 15_000 });
			const plate = page.locator('[data-region="swap-plate"]');
			await expect(plate).toContainText('Pick a ready song · spot kept');
			await expect(plate).toHaveScreenshot(`turn-swap-${w}.png`, { animations: 'disabled' });
		});
	});

test('G-25 §5: a turn yielded while picking (still first in the line) shows the same screen', async ({ room }) => {
	const page = await samOnTurn(room);
	await whileFailed(room, page, 'failed-yielded', async () => {
		await expect(page.locator(FAILED).getByRole('heading', { level: 1 })).toHaveText('Hold on, Sam');
	});
});

test('G-25-AT-01: at 320 Pick another song and Try this one again are in view', async ({ room }) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 320, height: 640 });
	const screen = page.locator(FAILED);
	await whileFailed(room, page, 'failed', async () => {
		await expect(screen.getByRole('button', { name: 'Pick another song' })).toBeInViewport({ ratio: 1 });
		await expect(screen.getByRole('button', { name: 'Try this one again' })).toBeInViewport({ ratio: 1 });
	});
});

test('G-25-AT-11: with its one retry spent, Try this one again is gone; Pick another song stays', async ({ room }) => {
	const page = await samOnTurn(room);
	const screen = page.locator(FAILED);
	await whileFailed(room, page, 'failed-retried', async () => {
		await expect(screen.getByRole('button', { name: 'Pick another song' })).toBeVisible();
		await expect(screen.getByRole('button', { name: 'Try this one again' })).toHaveCount(0);
	});
});

test('G-25-AT-07: focus lands on the h1; Tab → the primary → Try this one again; Try sends turn.retry', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator(FAILED);
	await whileFailed(room, page, 'failed-has-next', async () => {
		// Arrival focus (#5170): the page puts it on the heading; the test never moves it there by hand.
		await expect(screen.getByRole('heading', { level: 1 })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(screen.getByRole('button', { name: 'Sing Jolene instead' })).toBeFocused();
		await page.keyboard.press('Tab');
		const retry = screen.getByRole('button', { name: 'Try this one again' });
		await expect(retry).toBeFocused();
		await page.evaluate(() => ((window as unknown as { __ops: string[] }).__ops = []));
		await page.keyboard.press('Enter');
		await expect.poll(() => ops(page)).toContain('turn.retry');
		await expect(screen.getByRole('alert')).toHaveCount(1);
	});
});

test('G-25-AT-09, #5130: offline, Sing … instead and Try this one again wait and a tap toasts, no reason line; Pick another song works', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator(FAILED);
	const reason = screen.getByText("Changes wait until you're back.");
	await whileFailed(room, page, 'failed-has-next', async () => {
		await page.context().setOffline(true);
		try {
			const sing = screen.getByRole('button', { name: 'Sing Jolene instead' });
			await expect(sing).toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });
			await expectOfflineTap(page, sing);
			await expectOfflineTap(page, screen.getByRole('button', { name: 'Try this one again' }));
			await expect(reason).toHaveCount(0);
		} finally {
			await page.context().setOffline(false);
		}
	});
	await whileFailed(room, page, 'failed', async () => {
		await page.context().setOffline(true);
		try {
			await expect(screen.getByRole('button', { name: 'Pick another song' })).toBeEnabled({ timeout: 10_000 });
			await expect(screen.getByRole('button', { name: 'Try this one again' })).toHaveAttribute('aria-disabled', 'true');
			await expect(reason).toHaveCount(0);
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
