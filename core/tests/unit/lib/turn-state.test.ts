// G-24 §1.2 and §7.2: which `/turn` screen shows, row by row, and You're up's countdown.
import { expect, test } from 'bun:test';
import {
	deckTurnOf,
	guideName,
	leadInLeft,
	otherSinger,
	resolveTurnScreen,
	type TurnInput
} from '$lib/client/turn/turnState';

test('G-24-AT-17 (DL-OWN-22): the lead-in counts to the first sung line on the song clock, until 2 s before it', () => {
	const at = Date.parse('2026-12-11T21:00:00.000Z');
	const now = { state: 'playing' as const, firstLineSec: 8, positionSec: 1, positionAt: new Date(at).toISOString() };
	expect(leadInLeft(now, at)).toBe(7);
	expect(leadInLeft(now, at + 300)).toBe(7);
	expect(leadInLeft(now, at + 4_900)).toBe(3);
	// At 6 s in, the screen is Singing, with the TV's T-04.
	expect(leadInLeft(now, at + 5_000)).toBeNull();
	expect(leadInLeft({ ...now, firstLineSec: 2, positionSec: 0 }, at)).toBeNull();
	expect(leadInLeft({ ...now, state: 'paused' }, at)).toBeNull();
	expect(leadInLeft({ ...now, firstLineSec: null }, at)).toBeNull();
});

test("#4971 (G-24 §3.1, G-25 §4): a duet's mate is the other singer on either phone, none solo", () => {
	const sam = { id: 's-sam' };
	const mina = { id: 's-mina' };
	expect(otherSinger(sam, mina, 's-sam')).toBe(mina);
	// The partner's own phone: the lead, never themselves.
	expect(otherSinger(sam, mina, 's-mina')).toBe(sam);
	expect(otherSinger(sam, null, 's-sam')).toBeNull();
});

test('§3.1: the guide word: none or 0 is off, part way is low, all the way is full', () => {
	expect([null, 0, 0.35, 0.99, 1].map(guideName)).toEqual(['off', 'off', 'low', 'low', 'full']);
});
import { AFTER_RECONNECT, TurnCountdown, countdownFor } from '$lib/client/turn/countdown';

const here = { here: true, away: false };
const base = (over: Partial<TurnInput> = {}): TurnInput => ({
	me: 'sam',
	now: null,
	turns: new Map(),
	lineOrder: [],
	people: new Map([
		['sam', here],
		['priya', here]
	]),
	nextUp: null,
	myTurns: [],
	afterSong: false,
	...over
});
const onStage = (
	state: 'intro' | 'playing' | 'paused' | 'instrumental' | 'failed',
	partner?: string,
	singer = 'sam'
) => ({
	turnId: 't1',
	singer: { singerId: singer },
	partner: partner ? { singerId: partner } : null,
	state
});

test('rows 1-4: your song on stage is Song didn’t play, You’re up (or partner not ready), or Singing', () => {
	expect(resolveTurnScreen(base({ now: onStage('failed') }))).toBe('failed');
	expect(
		resolveTurnScreen(base({ now: onStage('intro'), turns: new Map([['t1', { status: 'picking', mine: true }]]) }))
	).toBe('failed');
	expect(resolveTurnScreen(base({ now: onStage('intro') }))).toBe('up');
	expect(resolveTurnScreen(base({ now: onStage('intro', 'priya') }))).toBe('up');
	const away = new Map([
		['sam', here],
		['priya', { here: true, away: true }]
	]);
	expect(resolveTurnScreen(base({ now: onStage('intro', 'priya'), people: away }))).toBe('partner');
	// As the joined partner: the other singer is Sam.
	const samGone = new Map([['priya', here]]);
	expect(resolveTurnScreen(base({ me: 'priya', now: onStage('intro', 'priya'), people: samGone }))).toBe('partner');
	for (const s of ['playing', 'paused', 'instrumental'] as const)
		expect(resolveTurnScreen(base({ now: onStage(s) }))).toBe('singing');
});

test('rows 5-9: someone else on stage leaves after-song, a yielded turn, On deck, Waiting, else none', () => {
	const theo = onStage('playing', undefined, 'theo');
	expect(resolveTurnScreen(base({ now: theo, afterSong: true }))).toBe('after');
	const mine = new Map([['t2', { status: 'picking' as const, mine: true }]]);
	expect(resolveTurnScreen(base({ now: theo, turns: mine, lineOrder: ['t2'] }))).toBe('failed-off');
	// A song that failed mid-song left the stage while the page watched: held for a new pick, so G-25, not after-song.
	expect(resolveTurnScreen(base({ now: null, turns: mine, lineOrder: ['t2'], afterSong: true }))).toBe('failed-off');
	const queued = new Map([['t2', { status: 'queued' as const, mine: true }]]);
	expect(resolveTurnScreen(base({ now: theo, turns: queued, lineOrder: ['t2'], nextUp: { turnId: 't2' } }))).toBe(
		'deck'
	);
	expect(resolveTurnScreen(base({ now: theo, turns: queued, lineOrder: ['t2'], myTurns: ['t2'] }))).toBe('waiting');
	expect(resolveTurnScreen(base({ now: theo }))).toBe('none');
	expect(resolveTurnScreen(base({ me: undefined, now: onStage('intro') }))).toBe('none');
});

test("D-11 / D-12: your front turn whose song can't be made, or waits for a maker, says so where On deck was", () => {
	const theo = onStage('playing', undefined, 'theo');
	for (const status of ['failed', 'held'] as const) {
		const turns = new Map([['t2', { status, mine: true }]]);
		expect(resolveTurnScreen(base({ now: theo, turns, lineOrder: ['t2'], myTurns: ['t2'] }))).toBe('cant');
	}
	// Someone else's failed turn in front: yours, next behind it, is On deck as before.
	const behind = new Map([
		['t2', { status: 'failed' as const, mine: false }],
		['t3', { status: 'queued' as const, mine: true }]
	]);
	expect(resolveTurnScreen(base({ now: theo, turns: behind, lineOrder: ['t2', 't3'], nextUp: { turnId: 't3' } }))).toBe(
		'deck'
	);
	// A failed turn of yours further back leaves Waiting alone.
	const back = new Map([
		['t2', { status: 'queued' as const, mine: false }],
		['t3', { status: 'failed' as const, mine: true }]
	]);
	expect(resolveTurnScreen(base({ now: theo, turns: back, lineOrder: ['t2', 't3'], myTurns: ['t3'] }))).toBe('waiting');
});

test('#5646 (G-23, DL-BLD-205): the drawer subpage shows your next turn while it is On deck, else nothing', () => {
	const theo = onStage('playing', undefined, 'theo');
	const queued = new Map([['t2', { status: 'queued' as const, mine: true }]]);
	const deck = { now: theo, turns: queued, lineOrder: ['t2'], nextUp: { turnId: 't2' } };
	expect(deckTurnOf(base(deck))).toBe('t2');
	// The song just ended: still On deck for the subpage, which has no after-song screen of its own.
	expect(deckTurnOf(base({ ...deck, afterSong: true }))).toBe('t2');
	expect(deckTurnOf(base({ now: theo, turns: queued, lineOrder: ['t2'], myTurns: ['t2'] }))).toBeNull();
	expect(deckTurnOf(base({ ...deck, now: onStage('intro') }))).toBeNull();
});

test('§7.2: the count ticks to 0 and asks once; it holds offline and comes back at 3; a partner hold stops it', () => {
	const c = new TurnCountdown(5);
	const on = { offline: false, other: false };
	expect(c.step(on)).toBe(false);
	expect(c.left).toBe(4);
	expect(c.step({ offline: true, other: false })).toBe(false);
	expect(c.step({ offline: true, other: false })).toBe(false);
	expect(c.left).toBe(4);
	expect(c.step(on)).toBe(false);
	expect(c.left).toBe(AFTER_RECONNECT);
	expect(c.step({ offline: false, other: true })).toBe(false);
	expect(c.left).toBe(3);
	expect(c.step(on)).toBe(false);
	expect(c.step(on)).toBe(false);
	expect(c.step(on)).toBe(true);
	expect(c.left).toBe(0);
	expect(c.step(on)).toBe(false);
});

test('§7.2, AR-25: back from a drop the count is 3 at once, not the held one until the next second', () => {
	const c = new TurnCountdown(5);
	expect(c.connection(true)).toBe(false);
	expect(c.left).toBe(5);
	// True: the page starts its second over.
	expect(c.connection(false)).toBe(true);
	expect(c.left).toBe(AFTER_RECONNECT);
	expect(c.step({ offline: false, other: false })).toBe(false);
	expect(c.left).toBe(2);
	// Online with no drop in between moves nothing.
	expect(c.connection(false)).toBe(false);
	expect(c.left).toBe(2);
});

test('#5139 (§1.3): a held count catches up to what the server has left, never back up', () => {
	const c = new TurnCountdown(5);
	c.step({ offline: false, other: true });
	expect(c.left).toBe(5);
	c.catchUp(2);
	expect(c.left).toBe(2);
	c.catchUp(4);
	expect(c.left).toBe(2);
	c.catchUp(-1);
	expect(c.left).toBe(0);
});

test('#4980 (DL-BLD-194): after the partner state the server counts again, and the phone follows it up', () => {
	const c = new TurnCountdown(5);
	c.catchUp(2, '2026-12-12T20:00:02Z');
	expect(c.left).toBe(2);
	// The same deadline read again never goes back up.
	c.catchUp(3, '2026-12-12T20:00:02Z');
	expect(c.left).toBe(2);
	// A later `introUntil` is a new count: the phone holds no lower number that would send Start early.
	c.catchUp(5, '2026-12-12T20:00:09Z');
	expect(c.left).toBe(5);
});

test('§7.2: one count per turn, kept across visits; a room with 0 starts nothing by itself', () => {
	const a = countdownFor('turn-a', 5)!;
	a.step({ offline: false, other: false });
	expect(countdownFor('turn-a', 5)).toBe(a);
	expect(countdownFor('turn-a', 5)!.left).toBe(4);
	expect(countdownFor('turn-b', 0)).toBeNull();
});
