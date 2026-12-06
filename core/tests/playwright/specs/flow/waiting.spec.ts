// G-22 Waiting on an ENCORE_FIXTURES=1 build: at `theo` Sam's Valerie is 3rd behind Jo and Priya + Mina, with Theo
// on stage, so Sam's phone on `/turn` shows Waiting. Its copy and rows, `jo` (2nd), the duet, out of the line, 320 ×
// 130 %, the move to On deck in place, Let someone go first, and reduced motion.
// The fixture room reaches open sockets only (D-32), and a real-room frame that lands after a load resyncs the phone to
// the real room, so each check runs as one block that loads the state again and starts over when that happens.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';
import type { Moment } from '$lib/server/dev/fixture-registry';

const WAITING = '[data-turn-screen="waiting"]';
const QUICK = { timeout: 3_000 };

async function samOnTurn(room: FlowRoom): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	return guest.page;
}

async function whileWaiting(
	room: FlowRoom,
	page: Page,
	at: Moment,
	state: string | undefined,
	check: () => Promise<void>
): Promise<void> {
	await expect(async () => {
		await room.load(at, state);
		await expect(page.locator(WAITING)).toBeVisible(QUICK);
		await check();
	}).toPass({ timeout: 60_000 });
}

test('G-22-AT-06: theo shows Your song, 3rd, the buzz line and Before you: Theo on stage, then Jo and Priya + Mina', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator(WAITING);
	await whileWaiting(room, page, 'theo', undefined, async () => {
		await expect(screen.locator('[data-region="turn-place"] .song')).toHaveText('Your song: Valerie', QUICK);
		await expect(screen.getByRole('heading', { level: 1 })).toHaveText('3rd', QUICK);
		await expect(screen.getByText('in line', { exact: false }).first()).toBeVisible(QUICK);
		await expect(screen.getByText("We'll buzz you two songs before.")).toBeVisible(QUICK);
		const rows = screen.locator('[data-region="turn-before"] li');
		await expect(rows).toHaveCount(3, QUICK);
		await expect(rows.nth(0)).toContainText('Now singing', QUICK);
		await expect(rows.nth(0)).toContainText('Mr Brightside', QUICK);
		await expect(rows.nth(1)).toHaveText(/^1\s*Dancing Queen.*Jo/, QUICK);
		await expect(rows.nth(2)).toHaveText(/^2\s*Shallow.*Priya.*\+.*Mina/, QUICK);
		await expect(screen.getByRole('link', { name: 'See the whole line' })).toHaveAttribute('href', '/line', QUICK);
	});
	await whileWaiting(room, page, 'jo', undefined, async () => {
		await expect(screen.getByRole('heading', { level: 1 })).toHaveText('2nd', QUICK);
		await expect(screen.locator('[data-region="turn-before"] li')).toHaveCount(2, QUICK);
	});
});

test('G-22 §5: the duet says "with Priya"; out of the line offers Get back in line', async ({ room }) => {
	const page = await samOnTurn(room);
	const screen = page.locator(WAITING);
	await whileWaiting(room, page, 'theo', 'waiting-duet', async () => {
		await expect(screen.locator('[data-region="turn-place"] .song')).toHaveText('Your song: Valerie with Priya', QUICK);
	});
	await whileWaiting(room, page, 'theo', 'out-of-line', async () => {
		await expect(screen.getByText("You're out of the line")).toBeVisible(QUICK);
		await expect(screen.getByRole('button', { name: 'Get back in line' })).toBeVisible(QUICK);
		await expect(screen.getByRole('button', { name: 'Back to Discover' })).toBeVisible(QUICK);
	});
});

test('G-22-AT-01: at 320 × 130 % the place and Pick another song while you wait are in view', async ({ room }) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	const screen = page.locator(WAITING);
	await whileWaiting(room, page, 'theo', undefined, async () => {
		await expect(screen.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1, ...QUICK });
		const pick = screen.getByRole('button', { name: 'Pick another song while you wait' });
		await expect(pick).toBeInViewport({ ratio: 1, ...QUICK });
		// G-18 R10: the Now bar and the tabs sit under Waiting, and the actions stay above them.
		const bar = page.locator('[data-region="nowbar"]');
		await expect(bar.getByRole('navigation')).toBeVisible(QUICK);
		// Bounded like every check here: unbounded, a box whose element a real-room resync took away waits out the whole
		// toPass, which then never loads the room again.
		const [box, top] = await Promise.all([pick.boundingBox(QUICK), bar.boundingBox(QUICK)]);
		expect(box!.y + box!.height).toBeLessThanOrEqual(top!.y + 1);
	});
});

test('G-22-AT-07: when Sam becomes next the screen moves to On deck in place, with no navigation', async ({ room }) => {
	const page = await samOnTurn(room);
	await expect(async () => {
		await room.load('jo');
		await expect(page.locator(WAITING)).toBeVisible(QUICK);
		const length = await page.evaluate(() => history.length);
		await room.load('duet');
		await expect(page.locator('[data-turn-screen="deck"]').getByRole('heading', { name: "You're next" })).toBeVisible(
			QUICK
		);
		expect(new URL(page.url()).pathname).toBe('/turn');
		expect(await page.evaluate(() => history.length)).toBe(length);
	}).toPass({ timeout: 60_000 });
});

test('G-22-AT-08: focus starts on the place; Tab reaches the link, then the two actions; Let someone go first sends its op', async ({
	room
}) => {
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
	const screen = page.locator(WAITING);
	await whileWaiting(room, page, 'theo', undefined, async () => {
		await page.reload();
		await room.load('theo');
		await expect(screen.getByRole('heading', { level: 1 })).toBeFocused(QUICK);
		await page.keyboard.press('Tab');
		await expect(screen.getByRole('link', { name: 'See the whole line' })).toBeFocused(QUICK);
		await page.keyboard.press('Tab');
		await expect(screen.getByRole('button', { name: 'Pick another song while you wait' })).toBeFocused(QUICK);
		await page.keyboard.press('Tab');
		const later = screen.getByRole('button', { name: 'Let someone go first' });
		await expect(later).toBeFocused(QUICK);
	});
	await whileWaiting(room, page, 'theo', undefined, async () => {
		await page.evaluate(() => ((window as unknown as { __ops: string[] }).__ops = []));
		await screen.getByRole('button', { name: 'Let someone go first' }).click(QUICK);
		await expect
			.poll(() => page.evaluate(() => (window as unknown as { __ops: string[] }).__ops), QUICK)
			.toContain('line.let-others-first');
	});
});

for (const how of ['the OS setting', 'html[data-motion=reduce]'] as const) {
	test(`G-22-AT-09: with reduced motion (${how}) nothing runs and the place glow is steady`, async ({ room }) => {
		const page = await samOnTurn(room);
		if (how === 'the OS setting') await page.emulateMedia({ reducedMotion: 'reduce' });
		else await page.evaluate(() => (document.documentElement.dataset.motion = 'reduce'));
		await whileWaiting(room, page, 'theo', undefined, async () => {
			const running = await page.evaluate(
				() => document.getAnimations().filter((a) => a.playState === 'running').length
			);
			expect(running).toBe(0);
			const hum = await page.evaluate(() => {
				const h = document.querySelector('[data-turn-screen="waiting"] h1');
				return h ? getComputedStyle(h, '::before').animationName : null;
			});
			expect(hum).toBe('none');
		});
	});
}
