// QA-13 (05 §4.3; S-01, G-24 §7.2, AR-23, AR-25, D-20): `context.setOffline(true)` mid-flow on the phone. One offline
// phrase on every tab, its controls disabled with the consequence line; You're up holds its count and starts again
// from 3; an op queued offline lands once however often it is sent. You're up needs the fixture door (flow-room.ts);
// the rest is the real room of the same build.
import type { Page } from '@playwright/test';
import { test, expect, firstSnapshot } from '../../world/flow-room';
import { goOffline, openBrowseFromHome, openLine, queueReady } from '../../world/actors';
import { SEL } from '../../world/selectors';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';
import type { RoomSnapshot } from '$lib/contract/state';

const BANNER = '[data-region="conn-banner"]';
const UP = '[data-screen="G-24"]';
/** A control each tab disables offline, with the consequence line as its description (null: disabled only). */
const DISABLED: Record<string, [string, RegExp | null]> = {
	// S-01 §6 (#4983): Button's `offline`, aria-disabled with the tap's toast as its reason, no line beside it.
	'/playlists': [`button:has-text("${en.playlist.list.new}")`, new RegExp(`^${en.state.conn.tapToast}$`)],
	// ENC-NGSET-011: Leave is Profile's, asked in its row, and offline the row is disabled.
	// shortcut: an in-row ask has no offline reason yet; check the tap's toast as its description once #6267 lands.
	'/profile': ['[data-region="profile-leave"] [data-confirm-row]', null]
};

/** Every `cmd` op the page sends, read as it leaves its socket; `twice` sends each one again with its opId. */
function hookSends(page: Page, twice = false): Promise<void> {
	return page.addInitScript((again) => {
		const w = window as unknown as { __ops: string[] };
		w.__ops = [];
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			const cmd = typeof data === 'string' && data.startsWith('{"t":"cmd"');
			if (cmd) w.__ops.push((JSON.parse(data) as { op: { op: string } }).op.op);
			send.call(this, data);
			if (cmd && again) send.call(this, data);
		};
	}, twice);
}
const sent = (page: Page, op: string) =>
	page.evaluate((o) => (window as unknown as { __ops: string[] }).__ops.filter((x) => x === o).length, op);

test('QA-13, S-01: one offline phrase on every tab; a control offline is disabled with the consequence line', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	for (const path of ['/', '/search', '/line', '/playlists', '/you', '/profile']) {
		await page.goto(path);
		await page.waitForLoadState('networkidle');
		await goOffline(page);
		// Lean (#3548): the banner is the word alone, the same in the line or not.
		await expect(page.locator(`${BANNER} p`), path).toHaveText(en.state.conn.chip, { timeout: 6_000 });
		// Whatever else the page says about the connection ends on the same words. The shell's hidden status line reads
		// the banner's own word out (#5253), so it is the banner, not something else said.
		const said = await page
			.locator(`:is(p, [data-note]):not(${BANNER} *):not([data-region="conn-status"])`)
			.filter({ hasText: /reconnect|offline|connection|wait until/i })
			.allInnerTexts();
		for (const s of said)
			expect(s.replace(/\s+/g, ' ').trim(), `${path}: "${s}"`).toMatch(/Changes wait until you're back\.$/);
		const control = DISABLED[path];
		if (control) {
			const c = page.locator(control[0]).first();
			await expect(c, path).toBeDisabled();
			if (control[1]) await expect(c, path).toHaveAccessibleDescription(control[1]);
		}
		await page.context().setOffline(false);
		await expect(page.locator(BANNER)).toHaveText('Connected again', { timeout: 10_000 });
	}
});

test('#4983 S-01-AT-08, AT-11: offline, New playlist stays in the Tab order and a tap says why; the drawer and a sheet say Reconnecting…', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.goto('/playlists');
	await page.waitForLoadState('networkidle');
	await goOffline(page);
	const add = page.getByRole('button', { name: en.playlist.list.new }).first();
	await expect(add).toHaveAttribute('aria-disabled', 'true');
	await expect(add).not.toHaveAttribute('disabled');
	await expect(page.getByText(en.state.conn.wait, { exact: true })).toHaveCount(0);
	await add.click({ force: true });
	await expect(toast(page).getByText(en.state.conn.tapToast)).toBeVisible();
	// "Connected again" follows only a banner that showed, 3 s into the trouble (SHOW_AFTER_MS).
	await expect(page.locator(`${BANNER} p`)).toHaveText(en.state.conn.chip, { timeout: 6_000 });
	await page.context().setOffline(false);
	await expect(page.locator(BANNER)).toHaveText('Connected again', { timeout: 10_000 });

	await page.goto('/now?room=1');
	await expect(page.locator('[data-room-sheet]')).toBeVisible();
	await goOffline(page);
	const head = page.locator('[data-region="sheet-head"]').filter({ hasText: en.state.conn.chip });
	await expect(head).toHaveCount(1, { timeout: 6_000 });
	await page.context().setOffline(false);
	await expect(head).toHaveCount(0, { timeout: 10_000 });

	// On a phone `/now` is the Now page (ENC-NGNOW-001), so the drawer, whose head says it, opens from the handle.
	await page.goto('/');
	await page.locator('[data-region="nowbar"] .handle').click();
	await expect(page.locator('[data-drawer]')).toBeVisible();
	await goOffline(page);
	await expect(page.locator('[data-region="drawer-conn"]')).toHaveText(en.state.conn.chip, { timeout: 6_000 });
	await page.context().setOffline(false);
	await expect(page.locator('[data-region="drawer-conn"]')).toHaveCount(0, { timeout: 10_000 });
});

test("G-24-AT-13 (QA-13, §7.2, AR-25): offline, You're up holds its count; back, it starts again from 3 and sends one Start", async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	const page = guest.page;
	await hookSends(page);
	await page.clock.install();
	const snapshot = firstSnapshot(page);
	await page.reload();
	await snapshot;
	await room.load('theo', 'youre-up');
	const screen = page.locator(UP);
	const reason = screen.locator('.reason');
	await expect(reason).toHaveText('Starts by itself in 5');
	// Every count the page shows from here, in order ('-' while none is shown).
	await page.evaluate(() => {
		const w = window as unknown as { __counts: string[] };
		w.__counts = [];
		new MutationObserver(() => {
			const n = document.querySelector('[data-screen="G-24"] .reason b')?.textContent ?? '-';
			if (w.__counts.at(-1) !== n) w.__counts.push(n);
		}).observe(document.body, { subtree: true, childList: true, characterData: true });
	});

	await goOffline(page);
	// #5348: Start dims with S-01's banner, 3 s into the trouble (SHOW_AFTER_MS), on the page's clock.
	await page.clock.runFor(3_100);
	const waiting = screen.getByRole('button', { name: en.turn.up.waitingConn });
	await expect(waiting).toHaveAttribute('aria-disabled', 'true');
	// Lean P3 (#3706): its reason is the tap's toast.
	await expect(waiting).toHaveAccessibleDescription(en.state.conn.tapToast);
	// `force`: Playwright won't tap an aria-disabled control, which is the tap P3 answers.
	await waiting.click({ force: true });
	await expect(page.locator('[data-sonner-toaster]').getByText(en.state.conn.tapToast)).toBeVisible();
	await expect(reason).toHaveCount(0);
	// Well past the 5 s it had left: held, so nothing is sent.
	await page.clock.runFor(10_000);
	expect(await sent(page, 'play.resume')).toBe(0);

	await page.context().setOffline(false);
	// The dial's backoff runs on the page's clock: step it until the socket is back.
	const start = screen.getByRole('button', { name: en.turn.up.start, exact: true });
	await expect(async () => {
		await page.clock.runFor(100);
		await expect(start).toBeVisible({ timeout: 100 });
	}).toPass({ timeout: 20_000 });
	for (let s = 0; s < 8 && (await sent(page, 'play.resume')) === 0; s++) await page.clock.runFor(1_000);
	await expect.poll(() => sent(page, 'play.resume')).toBe(1);
	await page.clock.runFor(3_000);
	expect(await sent(page, 'play.resume')).toBe(1);
	// Back online the count is 3 at once, never the 5 it was held at (#3272), then 2, 1.
	const counts = await page.evaluate(() => (window as unknown as { __counts: string[] }).__counts);
	const back = counts.slice(counts.indexOf('-') + 1);
	expect(back.slice(0, 3), `counts shown: ${counts.join(' ')}`).toEqual(['3', '2', '1']);
});

test('QA-13, D-20: a song added offline lands once, though every send goes twice with its opId', async ({ world }) => {
	const page = await world.openPhone('Sam');
	const track = await world.awaitDemoTrack('prayer');
	await hookSends(page, true);
	const acks: string[] = [];
	page.on('websocket', (ws) =>
		ws.on('framereceived', ({ payload }) => {
			if (typeof payload === 'string' && payload.startsWith('{"t":"ack"'))
				acks.push((JSON.parse(payload) as { opId: string }).opId);
		})
	);
	const sentFrames: { opId: string; op: string }[] = [];
	page.on('websocket', (ws) =>
		ws.on('framesent', ({ payload }) => {
			if (typeof payload !== 'string' || !payload.startsWith('{"t":"cmd"')) return;
			const f = JSON.parse(payload) as { opId: string; op: { op: string } };
			sentFrames.push({ opId: f.opId, op: f.op.op });
		})
	);
	await page.goto('/');
	await openBrowseFromHome(page);
	await page.locator(SEL.search).first().fill('prayer');
	// ENC-NGSR-002: offline, a phone's flat row has no Add (AT-SR-05), so the add is the Song page's (ENC-NGSR-003).
	await page
		.locator(`[data-region="search-results"] [data-song-row="${track.id}"] button.open`)
		.click({ timeout: 15_000 });
	const add = page.locator('[data-region="push-page"]').getByRole('button', { name: en.search.row.add });
	await expect(add).toBeVisible({ timeout: 15_000 });

	await goOffline(page);
	await expect(page.locator(BANNER)).toBeVisible({ timeout: 6_000 });
	await add.click();
	await expect(toast(page).getByText(en.line.offlineMine)).toBeVisible();
	expect(sentFrames).toHaveLength(0);

	await page.context().setOffline(false);
	await expect
		.poll(() => sentFrames.filter((f) => f.op === 'line.add').length, { timeout: 15_000 })
		.toBeGreaterThanOrEqual(2);
	const opIds = new Set(sentFrames.filter((f) => f.op === 'line.add').map((f) => f.opId));
	expect(opIds.size, 'every send of the Add carries its one opId').toBe(1);
	const [opId] = opIds;
	// Each send is answered, the second with the first's ack (D-08 R3), and the room holds the song once.
	await expect.poll(() => acks.filter((a) => a === opId).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);

	const fresh = await page.context().newPage();
	const room = new Promise<RoomSnapshot>((resolve) =>
		fresh.on('websocket', (ws) =>
			ws.on('framereceived', ({ payload }) => {
				if (typeof payload !== 'string' || !payload.startsWith('{"t":"snapshot"')) return;
				resolve((JSON.parse(payload) as { room: RoomSnapshot }).room);
			})
		)
	);
	await fresh.goto('/line');
	const r = await room;
	const mine = [...r.turns, ...(r.now ? [r.now] : [])].filter((t) => 'songId' in t && t.songId === track.id);
	expect(mine, 'the room holds the offline Add once').toHaveLength(1);
});

test('QA-13, D-20: a Remove of your own song queued offline, sent twice, gets the same ack twice and no reject', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	const track = await world.awaitDemoTrack('prayer');
	await hookSends(page, true);
	const frames: string[] = [];
	page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => void frames.push(String(payload))));
	const removes: string[] = [];
	page.on('websocket', (ws) =>
		ws.on('framesent', ({ payload }) => {
			if (typeof payload !== 'string' || !payload.startsWith('{"t":"cmd"')) return;
			const f = JSON.parse(payload) as { opId: string; op: { op: string } };
			if (f.op.op === 'line.remove') removes.push(f.opId);
		})
	);
	await page.goto('/');
	// Not made yet, so it waits in the line rather than starting.
	await queueReady(page, 'prayer', track.id);
	await openLine(page);
	const row = page.locator('[data-region="line"] [data-line-row]');
	await expect(row).toHaveCount(1, { timeout: 10_000 });
	await page.waitForLoadState('networkidle');

	await goOffline(page);
	await expect(page.locator(BANNER)).toBeVisible({ timeout: 6_000 });
	await row.locator('button.more').click();
	await page.getByRole('menuitem', { name: en.line.menuRemoveFromLine }).click();
	await expect(toast(page).getByText(en.line.offlineMine)).toBeVisible();
	expect(removes).toHaveLength(0);

	await page.context().setOffline(false);
	await expect.poll(() => removes.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
	const [opId] = removes;
	expect(new Set(removes).size, 'every send of the Remove carries its one opId').toBe(1);
	// Only the opId can tell the second send from a new Remove of a row that is gone (D-08 R3): it gets the first's ack.
	const about = () =>
		frames.filter((f) => /^\{"t":"(ack|reject)"/.test(f) && (JSON.parse(f) as { opId?: string }).opId === opId);
	await expect.poll(() => about().length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
	await page.waitForTimeout(500);
	const rejects = frames.filter((f) => f.startsWith('{"t":"reject"'));
	expect(rejects, 'no send is refused').toEqual([]);
	const answers = about();
	expect(new Set(answers).size, `both acks are the same: ${answers.join(' | ')}`).toBe(1);
	await expect(row).toHaveCount(0);
});
