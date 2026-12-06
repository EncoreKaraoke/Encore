// G-23 On deck on an ENCORE_FIXTURES=1 build: at `duet` Priya and Mina sing Shallow and Sam's Valerie is next, so
// Sam's phone on `/turn` shows On deck. Its copy, key and guide, I'm ready, the open duet, `late` (nobody singing,
// nobody behind), 320 × 130 %, keyboard, and reduced motion.
// The fixture room reaches open sockets only (D-32), and a real-room frame that lands after a load resyncs the phone to
// the real room, so each check runs as one block that loads the state again and starts over when that happens.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';
import type { Moment } from '$lib/server/dev/fixture-registry';

const DECK = '[data-turn-screen="deck"]';
const QUICK = { timeout: 3_000 };

/** Sam's phone on `/turn`, every `cmd` op it sends recorded as it leaves its socket (kept across reloads). `before`
 *  runs ahead of the reload, so a socket route it sets takes the page's new socket. */
async function samOnTurn(room: FlowRoom, before?: (page: Page) => Promise<void>): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	await before?.(guest.page);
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

async function whileOnDeck(
	room: FlowRoom,
	page: Page,
	at: Moment,
	state: string | undefined,
	check: () => Promise<void>
): Promise<void> {
	await expect(async () => {
		await room.load(at, state);
		await expect(page.locator(DECK)).toBeVisible(QUICK);
		await check();
	}).toPass({ timeout: 60_000 });
}

test('G-23-AT-06: duet shows On deck, You’re next, after Priya and Mina, Valerie, Key 0 original and Guide Low', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		await expect(deck.getByText('On deck', { exact: true })).toBeVisible(QUICK);
		await expect(deck.getByRole('heading', { level: 1 })).toHaveText("You're next", QUICK);
		await expect(deck.getByText('After Priya and Mina finish Shallow')).toBeVisible(QUICK);
		await expect(deck.locator('[data-region="turn-song"]')).toContainText('Valerie', QUICK);
		await expect(deck.getByRole('group', { name: 'Key' })).toContainText('original', QUICK);
		await expect(deck.getByRole('radio', { name: 'Low' })).toHaveAttribute('aria-checked', 'true', QUICK);
	});
});

test('G-23 §5: ready shows the tag and I’m not ready after all; a joined duet "sing it together"', async ({ room }) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	await whileOnDeck(room, page, 'duet', 'deck-ready', async () => {
		await expect(deck.getByText('Ready. Waiting for Priya')).toBeVisible(QUICK);
		await expect(deck.getByRole('button', { name: "I'm not ready after all" })).toBeVisible(QUICK);
	});
	await whileOnDeck(room, page, 'duet', 'deck-duet', async () => {
		await expect(deck.getByText('sing it together')).toBeVisible(QUICK);
	});
});

test('G-23-AT-07: an open duet nobody claimed asks Sing it solo, Wait a turn or Leave the line', async ({ room }) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	await whileOnDeck(room, page, 'duet', 'deck-open', async () => {
		await expect(deck.getByText('No partner yet.')).toBeVisible(QUICK);
		await expect(deck.getByRole('button', { name: 'Sing it solo' })).toBeVisible(QUICK);
		await expect(deck.getByRole('button', { name: 'Wait a turn' })).toBeVisible(QUICK);
		await expect(deck.getByRole('button', { name: 'Leave the line' })).toBeVisible(QUICK);
		await expect(deck.getByRole('button', { name: "I'm ready" })).toHaveCount(0, QUICK);
		// app.js `#next/open`: the open duet is Islands in the Stream.
		await expect(deck.locator('[data-region="turn-song"]')).toContainText('Islands in the Stream', QUICK);
	});
});

test('G-18 R10: On deck has the Now bar and the tabs under it, with Clap for Get ready; the pill opens /line', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const bar = page.locator('[data-region="nowbar"]');
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		await expect(bar.getByRole('navigation')).toBeVisible(QUICK);
		await expect(bar.getByRole('button', { name: 'Clap' })).toBeVisible(QUICK);
		await expect(bar.getByRole('button', { name: 'Get ready' })).toHaveCount(0, QUICK);
		// The actions stay above the bar: the last one is not under it. Bounded, so a box a real-room resync took away
		// fails this try instead of waiting out the whole toPass.
		const [leave, top] = await Promise.all([
			page.getByRole('button', { name: 'Leave the line' }).boundingBox(QUICK),
			bar.boundingBox(QUICK)
		]);
		expect(leave!.y + leave!.height).toBeLessThanOrEqual(top!.y + 1);
	});
	// In the line, the pill opens the drawer on the line (G-18 §5), which /turn has as its own page.
	await bar.getByRole('button', { name: /You're next/ }).click();
	await expect(page).toHaveURL(/\/line$/);
});

test('G-23-AT-01: at 320 × 130 % I’m ready is in view', async ({ room }) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		await expect(page.locator(DECK).getByRole('button', { name: "I'm ready" })).toBeInViewport({ ratio: 1, ...QUICK });
	});
});

test('G-23-AT-08: focus on the sign; Tab → Key down → Key up → guide; I’m ready sends turn.ready', async ({ room }) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	await expect(async () => {
		// A fresh arrival each time, so focus starts on the sign again.
		const opened = page.waitForEvent('websocket');
		await page.reload();
		const ws = await opened;
		await ws.waitForEvent('framereceived', {
			predicate: (f) => typeof f.payload === 'string' && f.payload.includes('"t":"snapshot"'),
			timeout: 10_000
		});
		await room.load('duet');
		await expect(deck).toBeVisible(QUICK);
		await expect(deck.getByRole('heading', { level: 1 })).toBeFocused(QUICK);
		await page.keyboard.press('Tab');
		await expect(deck.getByRole('button', { name: 'Key down' })).toBeFocused(QUICK);
		await page.keyboard.press('Tab');
		await expect(deck.getByRole('button', { name: 'Key up' })).toBeFocused(QUICK);
		await page.keyboard.press('Tab');
		// The guide group is one tab stop (arrow keys inside).
		await expect(deck.locator('[role="radio"]:focus')).toHaveCount(1, QUICK);
		await page.evaluate(() => ((window as unknown as { __ops: string[] }).__ops = []));
		await deck.getByRole('button', { name: "I'm ready" }).click(QUICK);
		await expect.poll(() => ops(page), QUICK).toContain('turn.ready');
	}).toPass({ timeout: 90_000 });
});

/** Holds the server's answer to each `turn.prefs` until `release()`, so what shows before it can be seen (#2879). */
function holdPrefsAnswers() {
	const gate = { open: Promise.resolve(), release: () => {} };
	const arm = () => void (gate.open = new Promise<void>((go) => (gate.release = go)));
	const held = new Set<string>();
	const route = (page: Page) =>
		page.routeWebSocket(/\/ws\?role=phone/, (ws) => {
			const server = ws.connectToServer();
			ws.onMessage((m) => {
				const f = JSON.parse(String(m)) as { t?: string; opId?: string; op?: { op?: string } };
				if (f.t === 'cmd' && f.op?.op === 'turn.prefs' && f.opId) held.add(f.opId);
				server.send(m);
			});
			server.onMessage(async (m) => {
				const f = JSON.parse(String(m)) as { t?: string; opId?: string };
				if ((f.t === 'reject' || f.t === 'ack') && f.opId && held.has(f.opId)) await gate.open;
				ws.send(m);
			});
		});
	return { route, arm, release: () => gate.release() };
}

test('G-23 §7 (AR-22): a refused key change shows at once, then rolls back', async ({ room }) => {
	const answers = holdPrefsAnswers();
	const page = await samOnTurn(room, answers.route);
	const key = page.locator(DECK).getByRole('group', { name: 'Key' });
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		await expect(key).toContainText('original', QUICK);
		answers.arm();
		await key.getByRole('button', { name: 'Key up' }).click(QUICK);
		// The real room behind the fixture has no such turn, so the server refuses `turn.prefs`; its answer waits
		// until the optimistic "+1" has been seen, so a fast refusal can't roll it back before the check (#2879).
		try {
			await expect(key).toContainText('+1', QUICK);
		} finally {
			answers.release();
		}
		await expect(key).toContainText('original', { timeout: 10_000 });
		expect(await ops(page)).toContain('turn.prefs');
	});
});

test('G-23-AT-11: offline, every control is disabled and the reason shows once, linked from each', async ({ room }) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	const reason = deck.getByText("Changes wait until you're back.");
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		await page.context().setOffline(true);
		try {
			await expect(reason).toHaveCount(1, { timeout: 10_000 });
			const id = await reason.getAttribute('id');
			for (const name of ["I'm ready", 'Key down', 'Let someone go first', 'Leave the line'])
				await expect(deck.getByRole('button', { name })).toBeDisabled(QUICK);
			for (const name of ["I'm ready", 'Let someone go first', 'Leave the line'])
				await expect(deck.getByRole('button', { name })).toHaveAttribute('aria-describedby', id!, QUICK);
			await expect(deck.getByRole('group', { name: 'Key' })).toHaveAttribute('aria-describedby', id!, QUICK);
		} finally {
			await page.context().setOffline(false);
		}
	});
});

test('G-23-AT-12: at late (nobody behind) Let someone go first says so and sends nothing; nobody singing says As soon as the TV is ready', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	await whileOnDeck(room, page, 'late', undefined, async () => {
		await expect(deck.getByText('As soon as the TV is ready')).toBeVisible(QUICK);
		await page.evaluate(() => ((window as unknown as { __ops: string[] }).__ops = []));
		await deck.getByRole('button', { name: 'Let someone go first' }).click(QUICK);
		await expect(page.getByText('Nobody is behind you yet. You keep your place.')).toBeVisible(QUICK);
		expect(await ops(page)).not.toContain('line.let-others-first');
	});
});

for (const how of ['the OS setting', 'html[data-motion=reduce]'] as const) {
	test(`G-23-AT-10: with reduced motion (${how}) no flicker and nothing running`, async ({ room }) => {
		const page = await samOnTurn(room);
		if (how === 'the OS setting') await page.emulateMedia({ reducedMotion: 'reduce' });
		else await page.evaluate(() => (document.documentElement.dataset.motion = 'reduce'));
		await whileOnDeck(room, page, 'duet', undefined, async () => {
			await expect(page.locator(`${DECK} h1.lit`)).toHaveCount(0, QUICK);
			const running = await page.evaluate(
				() => document.getAnimations().filter((a) => a.playState === 'running').length
			);
			expect(running).toBe(0);
		});
	});
}

test('G-23 §9: You’re next flickers on under the flicker-on exception, once per turn', async ({ room }) => {
	const page = await samOnTurn(room);
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		await expect(page.locator(`${DECK} [data-motion-exception="flicker-on"] h1`)).toHaveCount(1, QUICK);
		expect(await page.evaluate(() => sessionStorage.getItem('enc-deck-lit:turn-sam-valerie'))).toBe('1');
	});
	// Away and back to the same turn: no second flicker.
	await room.load('theo');
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		await expect(page.locator(`${DECK} h1.lit`)).toHaveCount(0, QUICK);
	});
});
