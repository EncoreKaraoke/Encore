// G-22 Waiting on an ENCORE_FIXTURES=1 build: at `theo` Sam's Valerie is 3rd behind Jo and Priya + Mina, with Theo
// on stage, so Sam's phone on `/turn` shows Waiting. Its copy and rows, `jo` (2nd), the duet, out of the line, 320 ×
// 130 %, the move to On deck in place, Let someone go first, and reduced motion.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { en } from '$lib/copy/en';

const WAITING = '[data-turn-screen="waiting"]';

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
	await room.load(at, state);
	await expect(page.locator(WAITING)).toBeVisible();
	await check();
}

test('G-22-AT-06: theo shows Your song, 3rd, the coach mark and Before you: Theo on stage, then Jo and Priya + Mina', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator(WAITING);
	await whileWaiting(room, page, 'theo', undefined, async () => {
		await expect(screen.locator('[data-region="turn-place"] .song')).toHaveText('Your song: Valerie');
		await expect(screen.getByRole('heading', { level: 1 })).toHaveText('3rd');
		await expect(screen.getByText('in line', { exact: false }).first()).toBeVisible();
		await expect(screen.locator('[data-region="turn-coach"]')).toHaveText(
			/We'll buzz you. Put your phone down.\s*Got it/
		);
		const rows = screen.locator('[data-region="turn-before"] li');
		// DL-BLD-81 (#4111): with the coach mark up, whole rows only above the pinned actions, then "+1 more before you".
		await expect(rows).toHaveCount(2);
		await expect(screen.locator('[data-region="turn-before"] .more')).toHaveText(/\+\s*1 more before you/);
		await screen.locator('[data-region="turn-coach"]').getByRole('button', { name: 'Got it' }).click();
		await expect(rows).toHaveCount(3);
		await expect(rows.nth(0)).toContainText('Now singing');
		await expect(rows.nth(0)).toContainText('Mr Brightside');
		await expect(rows.nth(1)).toHaveText(/^1\s*Dancing Queen.*Jo/);
		await expect(rows.nth(2)).toHaveText(/^2\s*Shallow.*Priya.*\+.*Mina/);
		await expect(screen.getByRole('link', { name: 'See the line' })).toHaveAttribute('href', '/line');
	});
	await whileWaiting(room, page, 'jo', undefined, async () => {
		await expect(screen.getByRole('heading', { level: 1 })).toHaveText('2nd');
		await expect(screen.locator('[data-region="turn-before"] li')).toHaveCount(2);
	});
});

test('G-22 R5-28: Got it puts the coach mark away for good on this phone, across a reload', async ({ room }) => {
	const page = await samOnTurn(room);
	const coach = page.locator(`${WAITING} [data-region="turn-coach"]`);
	await expect(coach).toBeVisible();
	await coach.getByRole('button', { name: 'Got it' }).click();
	await expect(coach).toHaveCount(0);
	await page.reload();
	await expect(page.locator(WAITING)).toBeVisible();
	await expect(coach).toHaveCount(0);
});

test('G-22 §5: the duet says "with Priya"; out of the line offers Get back in line', async ({ room }) => {
	const page = await samOnTurn(room);
	const screen = page.locator(WAITING);
	await whileWaiting(room, page, 'theo', 'waiting-duet', async () => {
		await expect(screen.locator('[data-region="turn-place"] .song')).toHaveText('Your song: Valerie with Priya');
	});
	await whileWaiting(room, page, 'theo', 'out-of-line', async () => {
		await expect(screen.getByText("You're out of the line")).toBeVisible();
		await expect(screen.getByRole('button', { name: 'Get back in line' })).toBeVisible();
		await expect(screen.getByRole('button', { name: 'Back to Discover' })).toBeVisible();
	});
});

test("#5339: Wait a turn is the singer's: the duet's partner has none", async ({ room }) => {
	const page = await samOnTurn(room);
	const screen = page.locator(WAITING);
	await whileWaiting(room, page, 'theo', 'waiting-duet', async () => {
		await expect(screen.getByRole('button', { name: 'Wait a turn' })).toBeVisible();
	});
	await whileWaiting(room, page, 'theo', 'waiting-duet-mate', async () => {
		await expect(screen.getByRole('button', { name: 'Add another song' })).toBeVisible();
		await expect(screen.getByRole('button', { name: 'Wait a turn' })).toHaveCount(0);
	});
});

test('G-22-AT-01: at 320 × 130 % the place and Add another song are in view', async ({ room }) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	const screen = page.locator(WAITING);
	await whileWaiting(room, page, 'theo', undefined, async () => {
		await expect(screen.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
		const pick = screen.getByRole('button', { name: 'Add another song' });
		await expect(pick).toBeInViewport({ ratio: 1 });
		// G-18 R10: the Now bar and the tabs sit under Waiting, and the actions stay above them.
		const bar = page.locator('[data-region="nowbar"]');
		await expect(bar.getByRole('navigation')).toBeVisible();
		const [box, top] = await Promise.all([pick.boundingBox(), bar.boundingBox()]);
		expect(box!.y + box!.height).toBeLessThanOrEqual(top!.y + 1);
	});
});

// #4427: at 130 % no Before you row runs under the pinned actions: only whole rows, or just "+{n} more before you".
async function wholeRows(page: Page, at: Moment, total: number, width: number): Promise<void> {
	const screen = page.locator(WAITING);
	const before = screen.locator('[data-region="turn-before"]');
	const go = await screen.locator('[data-region="turn-actions"]').boundingBox();
	const rows = await before.locator('li').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().bottom));
	for (const b of rows) expect(b, `${at}: a row ends under the actions`).toBeLessThanOrEqual(go!.y);
	const more = before.locator('.more');
	if (rows.length < total) {
		await expect(more, at).toHaveText(new RegExp(`\\+\\s*${total - rows.length} more before you`));
		// At 320 × 640 the Before you heading itself starts under the actions, so the more line is reached by scrolling.
		if (width === 390) {
			const box = await more.boundingBox();
			expect(box!.y + box!.height, `${at}: the more line ends under the actions`).toBeLessThanOrEqual(go!.y);
		}
	} else await expect(more, at).toHaveCount(0);
}

// At 100 % too: the two-row floor gives way at 320 × 640 rather than cut a row.
for (const text of [100, 130] as const)
	for (const width of [390, 320])
		test(`G-22 #4427: at ${width} × ${text} % every row shown is whole above the actions, with and without the coach mark`, async ({
			room
		}) => {
			const page = await samOnTurn(room);
			await page.setViewportSize({ width, height: width === 390 ? 844 : 640 });
			if (text === 130) {
				// This phone's Bigger text (`enc-device`), as the You page sets it, read before the first paint.
				await page.evaluate(() => {
					const rec = JSON.parse(localStorage.getItem('enc-device') ?? '{}');
					localStorage.setItem('enc-device', JSON.stringify({ ...rec, v: 1, textSize: 130 }));
				});
				await page.reload();
				await expect(page.locator('html')).toHaveAttribute('data-text', '130');
			}
			const screen = page.locator(WAITING);
			for (const coach of [true, false])
				for (const [at, total] of [
					['theo', 3],
					['packed', 8]
				] as const)
					await whileWaiting(room, page, at, undefined, async () => {
						const mark = screen.locator('[data-region="turn-coach"]');
						if (!coach && (await mark.count())) await mark.getByRole('button', { name: 'Got it' }).click();
						await expect(mark).toHaveCount(coach ? 1 : 0);
						await expect.poll(() => wholeRows(page, at, total, width).then(() => true), { timeout: 5_000 }).toBe(true);
					});
		});

// #4452: the fit keeps room for the "+{n} more" line's real height only, so on a 390 phone at 100 % packed keeps two
// rows with the coach mark up, and the actions stay where they are pinned.
test('G-22 #4452: at 390 × 100 % packed shows two rows and "+6 more", the actions in their pinned place', async ({
	room
}) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 390, height: 844 });
	const screen = page.locator(WAITING);
	await whileWaiting(room, page, 'packed', undefined, async () => {
		await expect(screen.locator('[data-region="turn-coach"]')).toHaveCount(1);
		await expect(screen.locator('[data-region="turn-before"] li')).toHaveCount(2);
		await expect.poll(() => wholeRows(page, 'packed', 8, 390).then(() => true), { timeout: 5_000 }).toBe(true);
		const [box, pinned] = await screen
			.locator('[data-region="turn-actions"]')
			.evaluate((el) => [el.getBoundingClientRect().bottom, innerHeight - parseFloat(getComputedStyle(el).bottom)]);
		// Where the list ends short of it they sit higher, in the page's flow; never lower.
		expect(box!, 'the actions are pushed below their pinned place').toBeLessThanOrEqual(pinned! + 1);
	});
});

// #4427: the text size can change with Waiting open; the gallery's switch and Bigger text both set the root's `data-text`.
test('G-22 #4427: when the text size changes with Waiting open, the rows refit', async ({ room }) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 390, height: 844 });
	const rows = page.locator(`${WAITING} [data-region="turn-before"] li`);
	await whileWaiting(room, page, 'packed', undefined, async () => {
		await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(1);
		const at100 = await rows.count();
		await page.evaluate(() => document.documentElement.setAttribute('data-text', '130'));
		await expect.poll(() => rows.count()).toBeLessThan(at100);
		await expect.poll(() => wholeRows(page, 'packed', 8, 390).then(() => true), { timeout: 5_000 }).toBe(true);
		await page.evaluate(() => document.documentElement.removeAttribute('data-text'));
		await expect(rows).toHaveCount(at100);
	});
});

test('G-22-AT-07: when Sam becomes next the screen moves to On deck in its place, with no new entry', async ({
	room
}) => {
	const page = await samOnTurn(room);
	await room.load('jo');
	await expect(page.locator(WAITING)).toBeVisible();
	const length = await page.evaluate(() => history.length);
	await room.load('duet');
	await expect(page.locator('[data-turn-screen="deck"]').getByRole('heading', { name: "You're next" })).toBeVisible();
	// DL-BLD-205: On deck is the drawer's subpage, so `/turn` hands its entry over to `/now/deck`.
	expect(new URL(page.url()).pathname).toBe('/now/deck');
	expect(await page.evaluate(() => history.length)).toBe(length);
});

/** A client-side move to `href`, as a tap on a link makes it (a push, the socket kept). */
async function follow(page: Page, href: string): Promise<void> {
	await page.evaluate((to) => {
		const a = Object.assign(document.createElement('a'), { href: to, textContent: 'go' });
		document.querySelector('main')?.append(a);
		a.click();
	}, href);
	await page.waitForURL((u) => `${u.pathname}${u.search}` === href);
}

test('G-22-AT-03: opened from Discover, Waiting turning into On deck takes its entry; Back returns to Discover', async ({
	room
}) => {
	const { guest } = await room.open('jo', { guest: '/', host: '/search', tv: '/tv' });
	const page = guest.page;
	await follow(page, '/turn?at=jo');
	await room.load('jo');
	await expect(page.locator(WAITING).getByRole('heading', { level: 1 })).toHaveText('2nd');
	const length = await page.evaluate(() => history.length);
	await room.load('duet');
	await expect(page.locator('[data-turn-screen="deck"]').getByRole('heading', { name: "You're next" })).toBeVisible();
	expect(new URL(page.url()).pathname).toBe('/now/deck');
	expect(await page.evaluate(() => history.length)).toBe(length);
	await page.goBack();
	await page.waitForURL((u) => u.pathname === '/');
	await expect(page.locator('[data-turn-screen]')).toHaveCount(0);
});

test('G-22-AT-10: offline 3.1 s, the banner says Reconnecting… alone with Try again, the place stays 3rd and Wait a turn is off', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator(WAITING);
	await whileWaiting(room, page, 'theo', undefined, async () => {
		await page.context().setOffline(true);
		// The banner's grace (S-01 §5) is 3 s.
		await page.waitForTimeout(3_100);
		const banner = page.locator('[data-region="conn-banner"]');
		// Lean (#3548): the word alone, no second sentence.
		await expect(banner.locator('p')).toHaveText(en.nowbar.reconnecting, { timeout: 10_000 });
		await expect(banner.getByRole('button', { name: en.state.tryAgain })).toBeVisible();
		await expect(screen.getByRole('heading', { level: 1 })).toHaveText('3rd');
		await expect(screen.getByRole('button', { name: 'Wait a turn' })).toHaveAttribute('aria-disabled', 'true');
		await page.context().setOffline(false);
	});
});

test('G-22-AT-12: at theo, Before you is the TV’s Up next order up to Sam: Jo, then Priya + Mina', async ({ room }) => {
	const { guest, tv } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	const page = guest.page;
	const screen = page.locator(WAITING);
	await expect(screen).toBeVisible();
	const coach = screen.locator('[data-region="turn-coach"]');
	if (await coach.count()) await coach.getByRole('button', { name: 'Got it' }).click();
	const rows = screen.locator('[data-region="turn-before"] li');
	await expect(rows).toHaveCount(3);
	// The TV's own snapshot is what it draws; its line runs Jo's and Priya + Mina's songs, then Sam's Valerie. The
	// phone's rows after Now singing name the same songs in the same order (the names are AT-06's).
	type TvLine = { line?: { turns: { id: string; song?: { title: string } }[] } };
	const tvTurns = () => (tv.room() as unknown as TvLine | undefined)?.line?.turns ?? [];
	await expect.poll(() => tvTurns().length).toBeGreaterThan(2);
	const tvLine = tvTurns();
	const samAt = tvLine.findIndex((r) => r.id === 'turn-sam-valerie');
	expect(samAt).toBe(2);
	const phone = await rows.evaluateAll((els) => els.slice(1).map((el) => el.textContent ?? ''));
	expect(phone).toHaveLength(samAt);
	for (const [i, r] of tvLine.slice(0, samAt).entries()) expect(phone[i]).toContain(r.song!.title);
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
		await expect(screen.getByRole('heading', { level: 1 })).toBeFocused();
		// The first time on this phone, the coach mark's Got it comes first (R5-28).
		await page.keyboard.press('Tab');
		await expect(screen.getByRole('button', { name: 'Got it' })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(screen.getByRole('link', { name: 'See the line' })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(screen.getByRole('button', { name: 'Add another song' })).toBeFocused();
		await page.keyboard.press('Tab');
		const later = screen.getByRole('button', { name: 'Wait a turn' });
		await expect(later).toBeFocused();
	});
	await whileWaiting(room, page, 'theo', undefined, async () => {
		await page.evaluate(() => ((window as unknown as { __ops: string[] }).__ops = []));
		await screen.getByRole('button', { name: 'Wait a turn' }).click();
		await expect
			.poll(() => page.evaluate(() => (window as unknown as { __ops: string[] }).__ops))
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
