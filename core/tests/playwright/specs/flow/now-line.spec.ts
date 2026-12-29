// ENC-NGNOW-003 (next-gen now.md §1, §4, §6, §7): the whole line on Now, on an ENCORE_FIXTURES=1 build. Under fair
// rotation it is grouped under This round, Round 2… as headings, with your rows filled and tagged You (AT-NOW-05);
// with the line locked (`lock-all`) your own song's grip swaps it among your places, and the host's (`host=me`) grip
// moves anyone (AT-NOW-06);
// Mine with no songs has one Find a song (AT-NOW-07).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const QUICK = { timeout: 5_000 };
const LINE = '[data-region="now-page"] [data-region="line"]';
type Op = { op: string; [k: string]: unknown };

/** Every `cmd` op the page sends, kept across reloads (as flow 04's). */
async function recordOps(page: Page): Promise<void> {
	await page.addInitScript(() => {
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
}
const sent = (page: Page) => page.evaluate(() => (window as unknown as { __ops: Op[] }).__ops);
const op = (name: string, more: Record<string, unknown> = {}) => expect.objectContaining({ op: name, ...more });
/** A view's song rows, not its round headings. */
const rows = (page: Page, view: 'everyone' | 'mine') =>
	page.locator(`${LINE} [data-view="${view}"] > li:has([data-line-row])`);

/** A row's grip, picked up and moved `n` places up from the keyboard (Space, ArrowUp × n, Space). */
async function liftUp(page: Page, row: ReturnType<Page['locator']>, n: number): Promise<void> {
	await row.locator('[data-grip]').focus(QUICK);
	await page.keyboard.press('Space');
	for (let i = 0; i < n; i++) await page.keyboard.press('ArrowUp');
	await page.keyboard.press('Space');
}

test('AT-NOW-05: under fair rotation Now groups the line under This round and Round 2, your rows lit', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/now?at=packed');
	const line = page.locator(LINE);
	await expect(line.getByRole('heading', { level: 3, name: en.wide.line })).toBeVisible({ timeout: 15_000 });
	await expect(line.getByRole('button', { name: en.line.everyoneN(13) })).toHaveAttribute('aria-pressed', 'true');
	await expect(line.getByRole('heading', { level: 4, name: en.turn.waiting.nowSinging })).toBeVisible();
	const labels = line.locator('[data-view="everyone"]').getByRole('heading', { level: 4 });
	await expect(labels).toHaveText([en.wide.thisRound, en.line.round(2)]);
	const yours = rows(page, 'everyone').filter({ has: page.locator('[data-mine]') });
	await expect(yours).toHaveCount(1);
	await expect(yours).toContainText('Valerie');
	await expect(yours).toContainText('in 7 songs');
	await expect(yours.locator('.you')).toHaveText(en.singer.you);
	// Only your own rows are tagged, and lit: their fill is not the others'.
	await expect(rows(page, 'everyone').locator('.you')).toHaveCount(1);
	const fill = (row: ReturnType<Page['locator']>) =>
		row.locator('[data-line-row]').evaluate((el) => getComputedStyle(el).backgroundColor);
	expect(await fill(yours)).not.toBe(await fill(rows(page, 'everyone').filter({ hasText: 'Dancing Queen' })));
});

test('Now leaves the one-time round hint for the drawer, which shows it', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/now', host: '/search', tv: '/tv' });
	const page = guest.page;
	// `mine-seed` gives Sam a second song, past the Round 2 marker.
	await room.load('theo', 'mine-seed');
	const own = rows(page, 'everyone').filter({ has: page.locator('[data-mine]') });
	await expect(own.nth(1)).toBeVisible({ timeout: 15_000 });
	await expect(page.getByText(en.line.roundHint)).toHaveCount(0);
	await page.goto('/you?at=theo');
	await room.load('theo', 'mine-seed');
	await page.locator('[data-region="nowbar"] .handle').click({ timeout: 15_000 });
	const drawer = page.getByRole('dialog', { name: 'Now playing, the line and the room' });
	await expect(drawer.getByText(en.line.roundHint)).toBeVisible(QUICK);
});

test('AT-NOW-06: with the line locked a guest’s grip swaps their own song among their places; the host moves anyone', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/now', host: '/search', tv: '/tv' });
	const sam = guest.page;
	await recordOps(sam);
	// The reload loads `?at=theo` again, so the state goes on after it. `lock-all` is Alex's lock on the line.
	await sam.reload();
	await room.load('theo', 'mine-seed,lock-all');
	const own = rows(sam, 'everyone').filter({ has: sam.locator('[data-mine]') });
	await expect(own.nth(1)).toBeVisible({ timeout: 15_000 });
	// Someone else's row has no grip for Sam; his own do.
	await expect(
		rows(sam, 'everyone')
			.filter({ hasNot: sam.locator('[data-mine]') })
			.locator('[data-grip]')
	).toHaveCount(0);
	// Lifted past his first song, his second takes its place among his own (a lift past others' songs alone is no move).
	const mine = await rows(sam, 'everyone').evaluateAll((lis) =>
		lis.flatMap((li, i) => (li.querySelector('[data-mine]') ? [i] : []))
	);
	await liftUp(sam, own.nth(1), mine[1]! - mine[0]!);
	await expect.poll(() => sent(sam), QUICK).toContainEqual(op('line.move-mine', { toMineIndex: 0 }));
	expect((await sent(sam)).some((o) => o.op === 'line.move')).toBe(false);

	// `host=me`: Sam is the host, and his grip moves anyone's song through the whole line.
	await room.load('theo', 'mine-seed', { host: 'me' });
	// Kai's Livin' on a Prayer, 4th, lifted past Sam's Valerie (the next song up holds its place).
	const theirs = rows(sam, 'everyone').filter({ hasText: "Livin' on a Prayer" });
	await expect(theirs.locator('[data-grip]')).toBeVisible(QUICK);
	await liftUp(sam, theirs, 1);
	await expect.poll(() => sent(sam), QUICK).toContainEqual(op('line.move', { toIndex: 2 }));
});

test('AT-NOW-07: Mine with no songs shows one Find a song', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/now', host: '/search', tv: '/tv' });
	// `line=1` keeps only the song on stage's turn, so none of the line is Sam's.
	await room.load('theo', undefined, { line: '1' });
	const line = guest.page.locator(LINE);
	await line.getByRole('button', { name: en.line.mineN(0) }).click({ timeout: 15_000 });
	await expect(line.getByText(en.line.mineEmpty)).toBeVisible();
	await expect(line.getByRole('button', { name: en.line.findSong })).toHaveCount(1);
});
