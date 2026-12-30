// ENC-QA-011 (#2027): flow 04 · See and change the line, step by step on its diagram (EncoreUI-Assets flows/04-queue.md),
// on an ENCORE_FIXTURES=1 build. Sam's phone (390 × 844) on Discover, `theo` has Sam's Valerie 3rd; `mine-seed` gives
// Sam four songs, the last one failed. Each step asserts the screen the diagram names (expectScreen) and its words.
// An action sends its op to the real room, which has no such turn (D-32), so the test checks the op went out.
// The fixture room reaches open sockets only, and a real-room frame can resync the phone, so each check is one block
// that loads the state again and starts over when that happens.
// Not here: the Undo toast after a move or a remove, and the TV naming who did it, need the real room's ack:
// probe/line.spec.ts (G-20-AT-07) and probe/row-menu.spec.ts have them; swipe-to-remove is G-20-AT-14's.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, type FlowRoom } from '../../world/flow-room';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { en } from '$lib/copy/en';

const QUICK = { timeout: 3_000 };
type Op = { op: string; [k: string]: unknown };
/** Sam's Valerie, 3rd in `theo` and the top of Mine in `mine-seed`. */
const VALERIE = 'turn-sam-valerie';
const LINE = '[data-region="line"]';
const everyone = (page: Page) => page.locator('[data-view="everyone"] > li');
const mine = (page: Page) => page.locator('[data-view="mine"] > li');

/** Sam on Discover, every `cmd` op the page sends recorded (kept across reloads). */
async function samLooks(room: FlowRoom, path = '/'): Promise<Page> {
	const { guest } = await room.open('theo', { guest: path, host: '/search', tv: '/tv' });
	await guest.page.addInitScript(() => {
		const w = window as unknown as { __ops: Op[] };
		w.__ops = [];
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (typeof data === 'string' && data.startsWith('{')) {
				const f = JSON.parse(data) as { t?: string; op?: Op };
				if (f.t === 'cmd' && f.op?.op) w.__ops.push(f.op);
			}
			return send.call(this, data);
		};
	});
	await guest.page.reload();
	return guest.page;
}
const sent = (page: Page) => page.evaluate(() => (window as unknown as { __ops: Op[] }).__ops);
const op = (name: string, more: Record<string, unknown> = {}) => expect.objectContaining({ op: name, ...more });

async function at(
	room: FlowRoom,
	moment: Moment,
	state: string | undefined,
	check: () => Promise<void>,
	o?: Record<string, string>
) {
	const where = `flow 04 never passed at ${moment}${state ? ` (${state})` : ''} in 60 s; the last try failed on`;
	await expect(async () => {
		await room.load(moment, state, o);
		await check();
	}, where).toPass({ timeout: 60_000 });
}

const NOW = '[data-region="now-page"]';
/** The line on Now (ENC-NGNOW-003), from the Now bar's pill: the phone has no drawer (ENC-NGBE-090). */
async function openLine(page: Page): Promise<void> {
	if (!(await page.locator(NOW).isVisible())) await page.locator('[data-region="nowbar"] .handle').click(QUICK);
	await expect(page.locator(NOW)).toBeVisible(QUICK);
	await expectScreen(page, 'G-20');
}
/** Now's Everyone and Mine carry their counts ("Everyone · 13", "Mine · 4"). */
const EVERYONE = /^Everyone · \d+$/;
const view = (page: Page, name: string | RegExp) =>
	page.locator(LINE).getByRole('button', { name, exact: typeof name === 'string' });

test('Flow 04 · tap the Now bar pill → Now, its line at Everyone, your song in view', async ({ room }) => {
	const page = await samLooks(room);
	await at(room, 'theo', undefined, async () => {
		if (await page.locator(NOW).isVisible()) await page.goto('/');
		await expectScreen(page, 'G-18');
		await expect(page.locator('[data-region="nowbar"] .open')).toContainText(/You're 3rd/, QUICK);
		await openLine(page);
		await expect(view(page, EVERYONE)).toHaveAttribute('aria-pressed', 'true', QUICK);
		const yours = everyone(page).filter({ hasText: 'Valerie' });
		await yours.scrollIntoViewIfNeeded(QUICK);
		await expect(yours).toBeInViewport(QUICK);
		await expect(everyone(page).filter({ hasText: 'Dancing Queen' })).toBeVisible(QUICK);
	});
});

test('Flow 04 · #5157: the pill by keyboard pushes Now and its ⌄ comes back; cold, Now’s ⌄ goes home', async ({
	room
}) => {
	const page = await samLooks(room);
	const now = page.locator(NOW);
	await at(room, 'theo', undefined, async () => {
		if (await now.isVisible()) await page.goto('/');
		const pill = page.locator('[data-region="nowbar"] .handle');
		await pill.focus(QUICK);
		await page.keyboard.press('Enter');
		await expect(now).toBeVisible(QUICK);
		await now.getByRole('button', { name: en.state.close }).click(QUICK);
		await expect(now).toBeHidden(QUICK);
		await expect(page).toHaveURL(/\/(\?|$)/, QUICK);
	});
	// Cold, a phone's `/now` is the Now page (ENC-NGNOW-001), not the drawer: its ⌄ replaces it with home.
	await page.goto('/now');
	await at(room, 'theo', undefined, async () => {
		const now = page.locator('[data-region="now-page"]');
		if (!(await now.isVisible())) await page.goto('/now');
		await expect(now).toBeVisible({ timeout: 10_000 });
		await now.getByRole('button', { name: en.state.close }).click();
		await expect(page).toHaveURL(/\/(\?|$)/, QUICK);
	});
});

test('Flow 04 · #5158: packed, a row ⋯ that takes focus scrolls clear of the sticky head (SC 2.4.11)', async ({
	room
}) => {
	const page = await samLooks(room);
	await at(room, 'packed', undefined, async () => {
		await openLine(page);
		const head = page.locator(`${LINE} div.head`);
		// Every ⋯ from the bottom up, as Shift+Tab reaches them: each one shows whole, under the head.
		const mores = everyone(page).locator('button.more');
		const n = await mores.count();
		expect(n).toBeGreaterThan(4);
		for (let i = n - 1; i >= 0; i--) {
			await mores.nth(i).focus(QUICK);
			// The drawer may scroll smoothly: wait for it to settle.
			const clear = async () => {
				const [h, m] = await Promise.all([head.boundingBox(), mores.nth(i).boundingBox()]);
				return m!.y - (h!.y + h!.height);
			};
			await expect.poll(clear, { message: `row ${i + 1}'s ⋯ under the head`, ...QUICK }).toBeGreaterThanOrEqual(-1);
		}
	});
});

test('Flow 04 · Mine → Mine (n): your songs and when each goes; Everyone → back to the whole line', async ({
	room
}) => {
	const page = await samLooks(room);
	await at(room, 'theo', 'mine-seed', async () => {
		await openLine(page);
		await view(page, en.line.mineN(4)).click(QUICK);
		await expect(view(page, en.line.mineN(4))).toHaveAttribute('aria-pressed', 'true', QUICK);
		await expect(mine(page)).toHaveCount(4, QUICK);
		await expect(mine(page).first()).toContainText('Valerie', QUICK);
		// Now's Mine says when, by its label and how far off (ENC-NGNOW-003): "This round · in 2 songs".
		await expect(mine(page).first()).toContainText(/in \d+ songs?|min/, QUICK);
		await view(page, EVERYONE).click(QUICK);
		await expect(everyone(page).filter({ hasText: 'Dancing Queen' })).toBeVisible(QUICK);
	});
});

test('Flow 04 · Everyone: drag the grip → the move is sent', async ({ room }) => {
	const page = await samLooks(room);
	await at(room, 'theo', undefined, async () => {
		await openLine(page);
		const grip = everyone(page).filter({ hasText: 'Valerie' }).locator('[data-grip]');
		// The grip's keyboard drag (G-20-AT-07): pick up, one place up, drop.
		await grip.focus(QUICK);
		await page.keyboard.press('Space');
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('Space');
		await expect.poll(() => sent(page), QUICK).toContainEqual(op('line.move', { turnId: VALERIE, toIndex: 1 }));
	});
});

test('Flow 04 · Everyone: ⋯ → Remove on your row → the remove is sent', async ({ room }) => {
	const page = await samLooks(room);
	await at(room, 'theo', undefined, async () => {
		await openLine(page);
		await everyone(page).filter({ hasText: 'Valerie' }).locator('button.more').click(QUICK);
		await expectScreen(page, 'G-21');
		await page.getByRole('menuitem', { name: en.line.menuRemove }).click(QUICK);
		await expect.poll(() => sent(page), QUICK).toContainEqual(op('line.remove', { turnId: VALERIE }));
	});
});

test('Flow 04 · nobody in line → The line is empty, and Mine says Find a song', async ({ room }) => {
	const page = await samLooks(room);
	await at(
		room,
		'theo',
		undefined,
		async () => {
			await openLine(page);
			await view(page, EVERYONE).click(QUICK);
			await expect(everyone(page)).toHaveCount(0, QUICK);
			// The room's Up for grabs songs stand in for the empty words when it has some (#1535).
			await expect(
				page.locator(LINE).getByText(en.line.empty).or(page.locator('[data-region="line-grabs"]'))
			).toBeVisible(QUICK);
			await view(page, en.line.mineN(0)).click(QUICK);
			await expect(page.locator(LINE).getByRole('button', { name: en.line.findSong })).toBeVisible(QUICK);
		},
		{ line: '0' }
	);
});

test('Flow 04 · people in line but no picks of mine → You have no songs yet; Find a song goes to Discover', async ({
	room
}) => {
	// With no song of Sam's the Now bar has no place to show, so The line opens at its own path.
	const page = await samLooks(room, '/line');
	await at(
		room,
		'theo',
		undefined,
		async () => {
			await openLine(page);
			await view(page, en.line.mineN(0)).click(QUICK);
			await expect(page.locator(LINE).getByText(en.line.mineEmpty)).toBeVisible(QUICK);
			await page.locator(LINE).getByRole('button', { name: en.line.findSong }).click(QUICK);
			await expect(page).toHaveURL(/\/(\?|$)/, QUICK);
			await expect(page.locator(NOW)).toBeHidden(QUICK);
		},
		{ line: '1' }
	);
});

test('Flow 04 · Mine: drag the handle → the new order is sent', async ({ room }) => {
	const page = await samLooks(room);
	await at(room, 'theo', 'mine-seed', async () => {
		await openLine(page);
		await view(page, en.line.mineN(4)).click(QUICK);
		await mine(page).nth(1).locator('[data-grip]').focus(QUICK);
		await page.keyboard.press('Space');
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('Space');
		await expect
			.poll(() => sent(page), QUICK)
			.toContainEqual(op('line.move-mine', { turnId: 'turn-sam-total-eclipse', toMineIndex: 0 }));
	});
});

test('Flow 04 · #4739: two songs out, two in: "2 songs out" with Get back in; Move counts the two; out rows have none', async ({
	room
}, info) => {
	const page = await samLooks(room);
	await page.setViewportSize({ width: 360, height: 800 });
	const menuOf = async (title: string) => {
		await mine(page).filter({ hasText: title }).locator('button.more').click(QUICK);
		return page.getByRole('menu');
	};
	await at(room, 'theo', 'out-some', async () => {
		await openLine(page);
		await view(page, en.line.mineN(4)).click(QUICK);
		const banner = page.locator(`${LINE} [data-region="line-out"]`);
		await expect(banner).toContainText(en.line.outSome(2), QUICK);
		await expect(banner.getByRole('button', { name: en.line.getBackIn })).toBeVisible(QUICK);
		await page.screenshot({ path: info.outputPath('mine-out-some-360.png') });
		// The last song in the line can't go further down: the server counts only those two.
		let menu = await menuOf('Total Eclipse of the Heart');
		await expect(menu.getByRole('menuitem', { name: en.line.menuMoveUp })).toBeEnabled(QUICK);
		await expect(menu.getByRole('menuitem', { name: en.line.menuMoveDown })).toBeDisabled(QUICK);
		await page.keyboard.press('Escape');
		const out = mine(page).filter({ hasText: 'Superstition' });
		await expect(out.locator('[data-grip]')).toHaveCount(0);
		menu = await menuOf('Superstition');
		await expect(menu.getByRole('menuitem', { name: en.line.menuRemove })).toBeVisible(QUICK);
		await expect(menu.getByRole('menuitem', { name: en.line.menuMoveUp })).toHaveCount(0);
		await expect(menu.getByRole('menuitem', { name: en.line.menuMoveDown })).toHaveCount(0);
		await page.keyboard.press('Escape');
	});
});

test('Flow 04 · Mine: menu → Remove, Swap, Let others go first, each sent from your top song', async ({ room }) => {
	const page = await samLooks(room);
	const menu = async (item: string) => {
		await mine(page).first().locator('button.more').click(QUICK);
		await expectScreen(page, 'G-21');
		await page.getByRole('menuitem', { name: item }).click(QUICK);
	};
	await at(room, 'theo', 'mine-seed', async () => {
		await openLine(page);
		await view(page, en.line.mineN(4)).click(QUICK);
		await menu(en.line.menuLater);
		await expect.poll(() => sent(page), QUICK).toContainEqual(op('line.let-others-first', { turnId: VALERIE }));
	});
	await at(room, 'theo', 'mine-seed', async () => {
		await openLine(page);
		await view(page, en.line.mineN(4)).click(QUICK);
		await menu(en.line.menuRemove);
		await expect.poll(() => sent(page), QUICK).toContainEqual(op('line.remove', { turnId: VALERIE }));
	});
	// Swap opens Discover to pick the replacement (flow 02 or 03).
	await at(room, 'theo', 'mine-seed', async () => {
		await openLine(page);
		await view(page, en.line.mineN(4)).click(QUICK);
		await menu(en.line.menuSwap);
		// ENC-NGRM-003: on the phone the Room tab's swap line says so, with no toast.
		await expect(page.locator('[data-region="swap-plate"]')).toContainText(en.discover.swapLineLead, QUICK);
	});
});

test('Flow 04 · G-21-AT-12 (as ruled on #5139): a pick that failed to prepare → its row says so, with Try again and Pick another; Remove is in its ⋯', async ({
	room
}) => {
	const page = await samLooks(room);
	await at(room, 'theo', 'mine-seed', async () => {
		await openLine(page);
		await view(page, en.line.mineN(4)).click(QUICK);
		const failed = mine(page).filter({ hasText: 'Zombie' });
		await expect(failed).toContainText(en.nowbar.cantMake, QUICK);
		const fix = failed.locator('[data-region="row-fix"]');
		await expect(fix.getByRole('button', { name: en.state.tryAgain })).toBeVisible(QUICK);
		await expect(fix.getByRole('button', { name: en.line.minePick })).toBeVisible(QUICK);
		// Try again is DL-D-58's second action, so Remove moved to the row's menu (#3005).
		await failed.locator('button[aria-haspopup="menu"]').click(QUICK);
		await expect(page.getByRole('menuitem', { name: en.line.menuRemove })).toBeVisible(QUICK);
		await page.keyboard.press('Escape');
		// #4178: at 320 the pair may stack, but no label breaks inside its button (each text run is one line box).
		await page.setViewportSize({ width: 320, height: 640 });
		await expect.poll(() => fix.getByRole('button').evaluateAll(oneLine), QUICK).toBe(true);
	});
});

/** Every text run inside the buttons lays out on one line. */
function oneLine(buttons: Element[]): boolean {
	return buttons.every((b) => {
		const walk = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
		for (let n = walk.nextNode(); n; n = walk.nextNode()) {
			if (!n.textContent?.trim()) continue;
			const r = document.createRange();
			r.selectNodeContents(n);
			if (r.getClientRects().length > 1) return false;
		}
		return true;
	});
}
