// ENC-QA-011 (#2027): flow 05 · Wait for my turn, step by step on its diagram (EncoreUI-Assets flows/05-wait.md), on an
// ENCORE_FIXTURES=1 build. Sam's phone (390 × 844) on `/turn`, the TV on `/tv`: `theo` has Sam's Valerie 3rd, `jo`
// 2nd, `duet` next, when `/turn` hands On deck to the Now bar drawer's subpage, `/now/deck` (DL-BLD-205). Each step asserts the screen the diagram names (expectScreen) and its words. An action sends its
// op to the real room, which has no such turn (D-32), so the step after it is the fixture state the action leads to.
// The fixture room reaches open sockets only, and a real-room frame can resync the phone, so each check is one block
// that loads the state again and starts over when that happens.
// Not here: "Host is asked: Wait, or move Sam later?" is flow 10's; the acked "Moved back one turn" toast is
// probe/my-pick-more.spec.ts's (G-21-AT-08), in a real room. On deck's "Still getting your song ready" (a preparing
// turn) and the long wait's "Find another song" have no fixture state yet.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, type FlowRoom, type Surface } from '../../world/flow-room';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { en } from '$lib/copy/en';
import { t as tvEn } from '$lib/copy/en-tv';

const QUICK = { timeout: 3_000 };
const PILL = '[data-region="nowbar"] .open .l2 .was';
/** T-04's header names who's next in its Then; the fixture states keep D-44's default, near the end only. */
const ALWAYS = { next: 'always' };

type Op = { op: string; [k: string]: unknown };
type Seen = { ops: Op[]; buzz: (number | number[])[] };
const sentOp = (op: string, more: Record<string, unknown> = {}) => expect.objectContaining({ op, ...more });

/** Sam on `/turn` and the TV, every `cmd` op Sam's page sends and every buzz it makes recorded (kept across reloads). */
async function samWaits(room: FlowRoom): Promise<{ page: Page; tv: Surface; guest: Surface }> {
	const { guest, tv } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	await guest.page.addInitScript(() => {
		const w = window as unknown as { __seen: Seen };
		w.__seen = { ops: [], buzz: [] };
		Object.defineProperty(navigator, 'vibrate', {
			configurable: true,
			value: (p: number | number[]) => (w.__seen.buzz.push(p), true)
		});
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (typeof data === 'string' && data.startsWith('{')) {
				const f = JSON.parse(data) as { t?: string; op?: Op };
				if (f.t === 'cmd' && f.op?.op) w.__seen.ops.push(f.op);
			}
			return send.call(this, data);
		};
	});
	await guest.page.reload();
	return { page: guest.page, tv, guest };
}
/** Sam's next turn in the fixture room the phone holds: the one On deck acts on. */
const samsNext = (guest: Surface) =>
	guest
		.room()
		?.turns.filter((x) => x.mine && x.place != null)
		.sort((a, b) => a.place! - b.place!)[0]?.id;
const seen = (page: Page) => page.evaluate(() => (window as unknown as { __seen: Seen }).__seen);
const forget = (page: Page) => page.evaluate(() => ((window as unknown as { __seen: Seen }).__seen.ops = []));

/** A timed-out block heads its error with the moment it loads, above the last attempt's own failure (the locator and
 *  what it waited for), so a test with two blocks says which one never passed. */
async function at(
	room: FlowRoom,
	moment: Moment,
	state: string | undefined,
	check: () => Promise<void>,
	overrides?: Record<string, string>
) {
	const where = `flow 05 never passed at ${moment}${state ? ` (${state})` : ''} in 60 s; the last try failed on`;
	await expect(async () => {
		await room.load(moment, state, overrides);
		await check();
	}, where).toPass({ timeout: 60_000 });
}

/** `at` in a room with Up next all song (D-44 `always`), so T-04's header names who's next in its Then. */
const atThen = (room: FlowRoom, moment: Moment, check: () => Promise<void>) =>
	at(room, moment, undefined, check, ALWAYS);

/** The TV names `name` next, in the header's Then. A stalled player's Catching up takes that place (#6054, Q2), as the
 *  fixture build's songs can for a moment, so it waits for that to clear first. */
async function namesNext(tv: Surface, name: string) {
	const header = tv.page.locator('[data-screen="T-04"] [data-tv-header]');
	// A stage that stalled says Catching up in Then's place until its audio is back; it must clear, then name who's next.
	await expect(header.locator('[data-tag="catching-up"]'), 'Catching up never cleared').toBeHidden({ timeout: 20_000 });
	await expect(header.locator('[data-then]')).toHaveText(`${tvEn.tv.header.then} ${name}`, QUICK);
}

/** `at` on `/turn`, opened as `room.open` opens it, with the moment's `?at=`: a bare `/turn` loads without the fixture
 *  room (Sam has no turn there), and one that loads while Sam is next hands On deck to `/now/deck` (DL-BLD-205). */
async function atTurn(
	room: FlowRoom,
	page: Page,
	moment: Moment,
	state: string | undefined,
	check: () => Promise<void>
) {
	await at(room, moment, state, async () => {
		if (new URL(page.url()).pathname !== '/turn') {
			await page.goto(`/turn?at=${moment}`);
			await room.load(moment, state);
		}
		await check();
	});
}

test('Flow 05 · song in my picks → Waiting: 3rd; phone idle, the TV shows Up next', async ({ room }) => {
	const { page, tv } = await samWaits(room);
	await atThen(room, 'theo', async () => {
		await expectScreen(page, 'G-22');
		await expectScreen(page, 'G-18');
		// R5-26 (#3740): over Waiting and On deck, which say your place, the pill's line 2 is empty.
		await expect(page.locator(PILL)).toHaveText('', QUICK);
		await expect(page.locator('[data-screen="G-22"] h1')).toHaveText('3rd', QUICK);
		await expect(page.getByText(en.turn.waiting.coach)).toBeVisible(QUICK);
		// The TV carries the waiting: Theo on stage, then Jo, by name. Her song waits for Get ready, in the last 20 s
		// (tv/t04-soon.spec.ts).
		await expectScreen(tv.page, 'T-04');
		await namesNext(tv, 'Jo');
	});
});

test('Flow 05 · two turns away → one soft buzz, and Waiting says 2nd', async ({ room }) => {
	const { page } = await samWaits(room);
	await at(room, 'theo', undefined, async () => {
		await expect(page.locator('[data-screen="G-22"] h1')).toHaveText('3rd', QUICK);
		// A vibrate before a user gesture is refused (buzz.svelte.ts), so Sam has touched the page.
		await page.locator('[data-screen="G-22"] h1').click(QUICK);
		// Not yet: at 3rd the phone stays quiet.
		expect((await seen(page)).buzz).toEqual([]);
		await room.load('jo');
		await expectScreen(page, 'G-22');
		await expect(page.locator('[data-screen="G-22"] h1')).toHaveText('2nd', QUICK);
		await expect(page.locator(PILL)).toHaveText('', QUICK);
		await expect.poll(async () => (await seen(page)).buzz, QUICK).toEqual([20]);
	});
});

test('Flow 05 · next song is mine → On deck, full screen: Valerie, key and guide, I’m ready; the TV says Sam is next', async ({
	room
}) => {
	const { page, tv } = await samWaits(room);
	await atThen(room, 'duet', async () => {
		await expectScreen(page, 'G-23');
		const deck = page.locator('[data-screen="G-23"]');
		await expect(deck.getByRole('heading', { level: 1 })).toHaveText(en.nowbar.youreNext, QUICK);
		await expect(deck.locator('[data-region="turn-song"]')).toContainText('Valerie', QUICK);
		await expect(deck.getByRole('group', { name: en.turn.sound.key })).toBeVisible(QUICK);
		await expect(deck.getByRole('radio', { name: en.turn.guide.low })).toBeVisible(QUICK);
		await expect(deck.getByRole('button', { name: en.turn.imReady })).toBeVisible(QUICK);
		await expect(page.locator(PILL)).toHaveText('', QUICK);
		await expectScreen(tv.page, 'T-04');
		await namesNext(tv, 'Sam');
	});
});

test('Flow 05 · I’m ready → Ready. Waiting for Priya and Mina to finish', async ({ room }) => {
	const { page, guest } = await samWaits(room);
	const deck = page.locator('[data-screen="G-23"]');
	// The state the tap leads to comes first: the real room refuses the tap's op, and the phone's rollback of its
	// optimistic ready can land on a later fixture state and undo its ready.
	await at(room, 'duet', 'deck-ready', async () => {
		await expectScreen(page, 'G-23');
		await expect(deck.getByText(/^Ready\. Waiting for Priya/)).toBeVisible(QUICK);
		await expect(deck.getByRole('button', { name: en.turn.notReady })).toBeVisible(QUICK);
	});
	await at(room, 'duet', undefined, async () => {
		const turnId = samsNext(guest);
		expect(turnId).toBeTruthy();
		await forget(page);
		await deck.getByRole('button', { name: en.turn.imReady }).click(QUICK);
		await expect
			.poll(async () => (await seen(page)).ops, QUICK)
			.toContainEqual(sentOp('turn.ready', { turnId, ready: true }));
	});
});

test('Flow 05 · Let someone go first → moved back one turn, and Waiting says 3rd again', async ({ room }) => {
	const { page, guest } = await samWaits(room);
	await at(room, 'duet', undefined, async () => {
		const turnId = samsNext(guest);
		expect(turnId).toBeTruthy();
		await forget(page);
		await page.locator('[data-screen="G-23"]').getByRole('button', { name: en.line.menuLater }).click(QUICK);
		await expect
			.poll(async () => (await seen(page)).ops, QUICK)
			.toContainEqual(sentOp('line.let-others-first', { turnId }));
	});
	// One turn back. On deck is the drawer's subpage (DL-BLD-205): it gives way to the drawer's song card in place.
	await at(room, 'theo', undefined, async () => {
		await expect(page.locator('[data-screen="G-23"]')).toHaveCount(0, QUICK);
		await expect(page.locator('[data-region="song-card"]')).toBeVisible(QUICK);
	});
	// `/turn` is Waiting, under the Now bar (Back1 → Bar).
	await page.goto('/turn?at=theo');
	await atTurn(room, page, 'theo', undefined, async () => {
		await expectScreen(page, 'G-22');
		await expectScreen(page, 'G-18');
		await expect(page.locator('[data-screen="G-22"] h1')).toHaveText('3rd', QUICK);
		await expect(page.locator(PILL)).toHaveText('', QUICK);
	});
});

test('Flow 05 · Not now, leave the line → out of the line, songs kept for later', async ({ room }) => {
	const { page } = await samWaits(room);
	await at(room, 'duet', undefined, async () => {
		await forget(page);
		await page.locator('[data-screen="G-23"]').getByRole('button', { name: en.turn.leave }).click(QUICK);
		await expect.poll(async () => (await seen(page)).ops, QUICK).toContainEqual(sentOp('line.step-out'));
	});
	// Out of the line, the drawer's subpage gives way to its song card (DL-BLD-205); `/turn` says why.
	await page.goto('/turn?at=theo');
	await atTurn(room, page, 'theo', 'out-of-line', async () => {
		await expectScreen(page, 'G-22');
		await expect(page.getByText(en.turn.outTitle)).toBeVisible(QUICK);
		await expect(page.getByText(en.line.outKept)).toBeVisible(QUICK);
		await expect(page.getByRole('button', { name: en.turn.getBackIn })).toBeVisible(QUICK);
		await expect(page.locator(PILL)).toHaveText(en.nowbar.outKept, QUICK);
	});
});

test('Flow 05 · phone offline → the TV still shows Sam is next; back before the song, On deck again', async ({
	room
}) => {
	const { page, tv } = await samWaits(room);
	const deck = page.locator('[data-screen="G-23"]');
	await atThen(room, 'duet', async () => {
		await expectScreen(page, 'G-23');
		await page.context().setOffline(true);
		try {
			// S-01 §6 (#5130): aria-disabled, the banner saying why.
			await expect(deck.getByRole('button', { name: en.turn.imReady })).toHaveAttribute('aria-disabled', 'true', {
				timeout: 10_000
			});
			await namesNext(tv, 'Sam');
		} finally {
			await page.context().setOffline(false);
		}
	});
	// Back: the phone lands on On deck with I'm ready live again.
	await at(room, 'duet', undefined, async () => {
		await expectScreen(page, 'G-23');
		await expect(deck.getByRole('button', { name: en.turn.imReady })).toBeEnabled(QUICK);
	});
});
