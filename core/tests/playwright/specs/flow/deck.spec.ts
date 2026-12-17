// G-23 On deck on an ENCORE_FIXTURES=1 build: at `duet` Priya and Mina sing Shallow and Sam's Valerie is next, so
// Sam's phone on `/turn` hands over to the Now bar drawer's On deck subpage, `/now/deck` (DL-BLD-205). Its copy, key
// and guide, I'm ready, the open duet, `late` (nobody singing, nobody behind), Back and the drawer's close,
// 320 × 130 %, keyboard, and reduced motion.
import type { Page } from '@playwright/test';
import { test, expect, firstSnapshot, type FlowRoom } from '../../world/flow-room';
import { expectOfflineTap, toastSaying } from '../../world/toast';
import type { Moment } from '$lib/server/dev/fixture-registry';

const DECK = '[data-turn-screen="deck"]';
/** The Now bar's line 2 for a place in the line (`nowbar.you3rd`): "You're 3rd · 10 min", its separator unbreakable. */
const PLACE = /You're \d+(st|nd|rd|th)\s·\s\d+ min/;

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
	await room.load(at, state);
	await expect(page.locator(DECK)).toBeVisible();
	await check();
}

test('G-23-AT-06: duet shows On deck, You’re next, after Priya and Mina, Valerie, Key 0 original and Guide Low', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		// R5-29: no "On deck" eyebrow; the page's title keeps it (#5170). R5-30: the When line names the song alone.
		await expect(page).toHaveURL(/\/now\/deck\?/);
		await expect(page).toHaveTitle('On deck');
		await expect(deck.getByText('On deck', { exact: true })).toHaveCount(0);
		await expect(deck.getByRole('heading', { level: 1 })).toHaveText("You're next");
		await expect(deck.getByText(/^After Shallow\b/)).toBeVisible();
		await expect(deck.locator('[data-region="turn-song"]')).toContainText('Valerie');
		await expect(deck.getByRole('group', { name: 'Key' })).toContainText('original');
		await expect(deck.getByRole('radio', { name: 'Low' })).toHaveAttribute('aria-checked', 'true');
	});
	// Once On deck moves on to You're up, `/turn` is "Your turn" again.
	await room.load('theo', 'youre-up');
	await expect(page.locator(DECK)).toHaveCount(0);
	await expect(page).toHaveTitle('Your turn');
});

test('G-23 §5: ready shows the tag and I’m not ready after all; a joined duet "sing it together"', async ({ room }) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	await whileOnDeck(room, page, 'duet', 'deck-ready', async () => {
		await expect(deck.getByText('Ready. Waiting for Priya')).toBeVisible();
		await expect(deck.getByRole('button', { name: "I'm not ready after all" })).toBeVisible();
	});
	await whileOnDeck(room, page, 'duet', 'deck-duet', async () => {
		await expect(deck.getByText('sing it together')).toBeVisible();
	});
});

test('#4514: a key the box has made says so under the stepper', async ({ room }) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	await whileOnDeck(room, page, 'duet', 'deck-key-ready', async () => {
		await expect(deck.locator('[data-region="turn-key-ready"]')).toHaveText('+2 ready');
	});
	await whileOnDeck(room, page, 'duet', 'deck-ready', async () => {
		await expect(deck.locator('[data-region="turn-key-ready"]')).toHaveCount(0);
	});
});

test("#5645: a TV that can't change the key: Key waits at 0 with the reason, as on Key and guide", async ({ room }) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	const key = deck.getByRole('group', { name: 'Key' });
	await whileOnDeck(room, page, 'duet', 'key-two,key-off', async () => {
		await expect(key).toContainText('original');
		await expect(key.getByRole('button', { name: 'Key down' })).toBeDisabled();
		await expect(key.getByRole('button', { name: 'Key up' })).toBeDisabled();
		await expect(key).toHaveAccessibleDescription('Key change is off on this TV.');
		await expect(deck.locator('[data-region="turn-key-ready"]')).toHaveCount(0);
	});
	// A key the box made plays on that TV too, so Key shows it, still waiting, with its ready tag.
	await whileOnDeck(room, page, 'duet', 'deck-key-ready,key-off', async () => {
		await expect(key).toContainText('+2');
		await expect(key.getByRole('button', { name: 'Key up' })).toBeDisabled();
		await expect(deck.locator('[data-region="turn-key-ready"]')).toHaveText('+2 ready');
	});
});

test("#5645: a TV that can't change the key with a box that makes it: Key stays on and says how the key is going", async ({
	room
}) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	const key = deck.getByRole('group', { name: 'Key' });
	const tag = deck.locator('[data-region="turn-key-made"]');
	await whileOnDeck(room, page, 'duet', 'key-two,key-made', async () => {
		await expect(key.getByRole('button', { name: 'Key up' })).toBeEnabled();
		await expect(key).not.toHaveAccessibleDescription('Key change is off on this TV.');
		await expect(tag).toHaveText('+2 · making');
	});
	await whileOnDeck(room, page, 'duet', 'key-two,key-made,key-unmade', async () => {
		await expect(tag).toHaveText("Can't make +2");
	});
	await whileOnDeck(room, page, 'duet', 'deck-key-ready,key-made', async () => {
		await expect(deck.locator('[data-region="turn-key-ready"]')).toHaveText('+2 ready');
		await expect(tag).toHaveCount(0);
	});
});

test('#5792: at 320 × 130 % a song with no guide mix shows Guide Off, greyed out, its reason inside the card', async ({
	room
}) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	const deck = page.locator(DECK);
	await whileOnDeck(room, page, 'duet', 'deck-no-guide', async () => {
		for (const name of ['Off', 'Low', 'Full']) await expect(deck.getByRole('radio', { name })).toBeDisabled();
		await expect(deck.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
		const why = deck.getByText('This song has no guide voice.');
		await expect(why).toBeVisible();
		const [line, card] = await Promise.all([
			why.boundingBox(),
			deck.locator('[data-region="turn-deck"]').boundingBox()
		]);
		expect(line!.x).toBeGreaterThanOrEqual(card!.x);
		expect(line!.x + line!.width).toBeLessThanOrEqual(card!.x + card!.width);
		// The key stays usable: only the guide waits on the song.
		await expect(deck.getByRole('button', { name: 'Key up' })).toBeEnabled();
	});
});

test("#5339: on deck as the duet's partner, I drop out and no Wait a turn", async ({ room }) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	await whileOnDeck(room, page, 'duet', 'deck-duet-mate', async () => {
		await expect(deck.getByRole('button', { name: 'I drop out' })).toBeVisible();
		await expect(deck.getByRole('button', { name: 'Leave the line' })).toHaveCount(0);
		await expect(deck.getByRole('button', { name: 'Wait a turn' })).toHaveCount(0);
	});
});

test('G-23-AT-07: an open duet nobody claimed asks Sing it solo, Wait a turn or Leave the line', async ({ room }) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	await whileOnDeck(room, page, 'duet', 'deck-open', async () => {
		await expect(deck.getByText('No partner yet.')).toBeVisible();
		await expect(deck.getByRole('button', { name: 'Sing it solo' })).toBeVisible();
		await expect(deck.getByRole('button', { name: 'Wait a turn' })).toBeVisible();
		await expect(deck.getByRole('button', { name: 'Leave the line' })).toBeVisible();
		await expect(deck.getByRole('button', { name: "I'm ready" })).toHaveCount(0);
		// app.js `#next/open`: the open duet is Islands in the Stream.
		await expect(deck.locator('[data-region="turn-song"]')).toContainText('Islands in the Stream');
	});
});

test('G-23-AT-03 (DL-BLD-205): Get ready opens On deck in the drawer; Back is its song card; the close shuts it', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/', host: '/search', tv: '/tv' });
	const page = guest.page;
	const bar = page.locator('[data-region="nowbar"]');
	const drawer = page.getByRole('dialog', { name: 'Now playing, the line and the room' });
	await room.load('duet');
	const length = await page.evaluate(() => history.length);
	await bar.getByRole('button', { name: 'Get ready' }).click();
	await expect(page).toHaveURL(/\/now\/deck$/);
	await expect(drawer.locator(DECK).getByRole('heading', { level: 1 })).toHaveText("You're next");
	expect(await page.evaluate(() => history.length)).toBe(length + 1);
	// Back: the drawer's song card on the same entry, not a step back in history.
	await drawer.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(page).toHaveURL(/\/now$/);
	await expect(drawer.locator(DECK)).toHaveCount(0);
	await expect(drawer.locator('[data-region="song-card"]')).toBeVisible();
	expect(await page.evaluate(() => history.length)).toBe(length + 1);
	// Again, then the drawer's own close: the page under it, with the bar's Get ready.
	await page.keyboard.press('Escape');
	await expect(drawer).toHaveCount(0);
	await bar.getByRole('button', { name: 'Get ready' }).click();
	await expect(drawer.locator(DECK)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(drawer).toHaveCount(0);
	expect(new URL(page.url()).pathname).toBe('/');
	await expect(bar.getByRole('button', { name: 'Get ready' })).toBeVisible();
});

test('G-23 (DL-BLD-205): a cold /now/deck opens the drawer on On deck; nobody next there shows the song card', async ({
	room
}) => {
	const { guest } = await room.open('duet', { guest: '/now/deck', host: '/search', tv: '/tv' });
	const drawer = guest.page.getByRole('dialog', { name: 'Now playing, the line and the room' });
	await expect(drawer.locator(DECK)).toBeVisible();
	await room.load('theo');
	await expect(drawer.locator(DECK)).toHaveCount(0);
	await expect(drawer.locator('[data-region="song-card"]')).toBeVisible();
	// #5771: the song card gives no place, so the Now bar's line 2, and its name, say it again.
	const open = guest.page.locator('[data-region="nowbar"] .open');
	await expect(open.locator('.l2')).toHaveText(PLACE);
	await expect(open).toHaveAccessibleName(PLACE);
	// Undo, or the line moving back: On deck again on the same entry.
	await room.load('duet');
	await expect(drawer.locator(DECK)).toBeVisible();
});

test('G-23-AT-04: when Sam is up, On deck turns into You’re up in place, with no new entry', async ({ room }) => {
	const page = await samOnTurn(room);
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		const length = await page.evaluate(() => history.length);
		// The fixture's stand-in for `turn.you-up`: Sam's turn on stage in its intro.
		await room.load('theo', 'youre-up');
		await expect(page.locator('[data-screen="G-24"]')).toBeVisible();
		expect(new URL(page.url()).pathname).toBe('/turn');
		expect(await page.evaluate(() => history.length)).toBe(length);
	});
});

test('G-23-AT-01: at 320 × 130 % I’m ready is in view, over neither the song nor past the card', async ({ room }) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		const deck = page.locator(DECK);
		const ready = deck.getByRole('button', { name: "I'm ready" });
		await expect(ready).toBeInViewport({ ratio: 1 });
		const box = (l: ReturnType<Page['locator']>) => l.boundingBox().then((b) => b!);
		const [song, go, card, up] = await Promise.all([
			box(deck.locator('[data-region="turn-song"] .title')),
			box(ready),
			box(deck.locator('[data-region="turn-deck"]')),
			box(deck.getByRole('button', { name: 'Key up' }))
		]);
		// #5402 (ruling A): only I'm ready is pinned, so the song's title isn't covered at the top of the scroll.
		expect(go.y).toBeGreaterThanOrEqual(song.y + song.height);
		// #5419: the key stepper stays inside the card.
		expect(up.x + up.width).toBeLessThanOrEqual(card.x + card.width);
	});
});

test('G-23-AT-08: focus on the sign; Tab → Key down → Key up → guide; I’m ready sends turn.ready', async ({ room }) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	// A fresh arrival, so focus starts on the sign. Its socket is watched from the moment it opens, so a first
	// snapshot that comes at once is not missed.
	const snapshot = firstSnapshot(page);
	await page.reload();
	await snapshot;
	await room.load('duet');
	await expect(deck).toBeVisible();
	await expect(deck.getByRole('heading', { level: 1 })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(deck.getByRole('button', { name: 'Key down' })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(deck.getByRole('button', { name: 'Key up' })).toBeFocused();
	await page.keyboard.press('Tab');
	// The guide group is one tab stop (arrow keys inside).
	await expect(deck.locator('[role="radio"]:focus')).toHaveCount(1);
	await page.evaluate(() => ((window as unknown as { __ops: string[] }).__ops = []));
	await deck.getByRole('button', { name: "I'm ready" }).click();
	await expect.poll(() => ops(page)).toContain('turn.ready');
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
		await expect(key).toContainText('original');
		answers.arm();
		await key.getByRole('button', { name: 'Key up' }).click();
		// The real room behind the fixture has no such turn, so the server refuses `turn.prefs`; its answer waits
		// until the optimistic "+1" has been seen, so a fast refusal can't roll it back before the check (#2879).
		try {
			await expect(key).toContainText('+1');
		} finally {
			answers.release();
		}
		await expect(key).toContainText('original', { timeout: 10_000 });
		expect(await ops(page)).toContain('turn.prefs');
	});
});

test('G-23-AT-11, #5130: offline, every control waits in the Tab order, a tap toasts why, and no reason line', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const deck = page.locator(DECK);
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		await page.context().setOffline(true);
		try {
			await expect(deck.getByRole('button', { name: "I'm ready" })).toHaveAttribute('aria-disabled', 'true', {
				timeout: 10_000
			});
			await page.evaluate(() => ((window as unknown as { __ops: string[] }).__ops = []));
			for (const name of ["I'm ready", 'Key down', 'Wait a turn', 'Leave the line'])
				await expectOfflineTap(page, deck.getByRole('button', { name }));
			await expectOfflineTap(page, deck.getByRole('radio', { name: 'Full' }));
			await expect(deck.getByText("Changes wait until you're back.")).toHaveCount(0);
			expect(await ops(page)).toEqual([]);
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
		await expect(deck.getByText('As soon as the TV is ready')).toBeVisible();
		await page.evaluate(() => ((window as unknown as { __ops: string[] }).__ops = []));
		await deck.getByRole('button', { name: 'Wait a turn' }).click();
		await expect(toastSaying(page, 'Nobody is behind you yet.')).toBeVisible();
		expect(await ops(page)).not.toContain('line.let-others-first');
	});
});

for (const how of ['the OS setting', 'html[data-motion=reduce]'] as const) {
	test(`G-23-AT-10: with reduced motion (${how}) no flicker and nothing running`, async ({ room }) => {
		const page = await samOnTurn(room);
		if (how === 'the OS setting') await page.emulateMedia({ reducedMotion: 'reduce' });
		else await page.evaluate(() => (document.documentElement.dataset.motion = 'reduce'));
		await whileOnDeck(room, page, 'duet', undefined, async () => {
			await expect(page.locator(`${DECK} h1.lit`)).toHaveCount(0);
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
		await expect(page.locator(`${DECK} [data-motion-exception="flicker-on"] h1`)).toHaveCount(1);
		expect(await page.evaluate(() => sessionStorage.getItem('enc-deck-lit:turn-sam-valerie'))).toBe('1');
	});
	// Away and back to the same turn: no second flicker.
	await room.load('theo');
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		await expect(page.locator(`${DECK} h1.lit`)).toHaveCount(0);
	});
});

// The PR's frames: DECK_SHOTS=<dir> writes them; any other run skips this.
test('frames: On deck at 320 × 130 %, scrolled top and bottom, at 320 × 200 % and 390', async ({ room }) => {
	const dir = process.env.DECK_SHOTS;
	test.skip(!dir, 'DECK_SHOTS not set');
	const page = await samOnTurn(room);
	const shot = async (name: string, width: number, height: number, text: string | null, end = false) => {
		await page.setViewportSize({ width, height });
		await page.evaluate((t) => {
			if (t === '130') document.documentElement.dataset.text = t;
			else delete document.documentElement.dataset.text;
			document.documentElement.style.fontSize = t === '200' ? '200%' : '';
		}, text);
		// The drawer's body scrolls, not the window: bring the subpage's first or last row into view.
		const row = end ? page.getByRole('button', { name: 'Leave the line' }) : page.locator(`${DECK} h1`);
		await row.evaluate((el, e) => el.scrollIntoView({ block: e ? 'end' : 'center' }), end);
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/${name}.png` });
	};
	await whileOnDeck(room, page, 'duet', undefined, async () => {
		await shot('deck-320-130-top', 320, 640, '130');
		await shot('deck-320-130-end', 320, 640, '130', true);
		await shot('deck-320-200-top', 320, 640, '200');
		await shot('deck-390', 390, 844, null);
		// The stepper's wrapped row (#5419): the value above − and + at 320 × 130 %.
		await shot('deck-320-130-top', 320, 640, '130');
		const up = page.locator('[data-region="turn-deck"]').getByRole('button', { name: 'Key up' });
		await up.evaluate((b) => b.scrollIntoView({ block: 'center' }));
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/deck-320-130-stepper.png` });
	});
	// #5645: the warn tag under Key at 320 × 200 %.
	await whileOnDeck(room, page, 'duet', 'key-two,key-made,key-unmade', async () => {
		await shot('deck-unmade-320-200-top', 320, 640, '200');
		await page.locator('[data-region="turn-key-made"]').evaluate((t) => t.scrollIntoView({ block: 'center' }));
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/deck-unmade-320-200.png` });
	});
	// #5792: a song with no guide mix, its Guide Off and greyed out with the reason, at 320 × 130 %.
	await whileOnDeck(room, page, 'duet', 'deck-no-guide', async () => {
		await shot('deck-no-guide-320-130-top', 320, 640, '130');
		await page.getByText('This song has no guide voice.').evaluate((t) => t.scrollIntoView({ block: 'center' }));
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/deck-no-guide-320-130.png` });
	});
});

// The PR's GIF frames: Get ready opens the subpage at 320, Back shows the song card. DECK_SHOTS=<dir> writes them.
test('frames: Get ready opens On deck in the drawer at 320, and Back returns to the song card', async ({ room }) => {
	const dir = process.env.DECK_SHOTS;
	test.skip(!dir, 'DECK_SHOTS not set');
	const { guest } = await room.open('theo', { guest: '/', host: '/search', tv: '/tv' });
	const page = guest.page;
	await page.setViewportSize({ width: 320, height: 640 });
	await room.load('duet');
	const bar = page.locator('[data-region="nowbar"]');
	await expect(bar.getByRole('button', { name: 'Get ready' })).toBeVisible();
	let n = 0;
	const frames = async (count: number) => {
		for (let i = 0; i < count; i++) {
			await page.screenshot({ path: `${dir}/gif-${String(n++).padStart(3, '0')}.png` });
			await page.waitForTimeout(60);
		}
	};
	await frames(6);
	await bar.getByRole('button', { name: 'Get ready' }).click();
	await frames(14);
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await frames(14);
	await page.screenshot({ path: `${dir}/deck-320-back.png` });
});
