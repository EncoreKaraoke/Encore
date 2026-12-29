import { expect, test } from 'bun:test';
import {
	allOut,
	canFor,
	canMine,
	fullLineOf,
	isOut,
	letOthersFirst,
	mineIdsOf,
	mineSubOf,
	movedLine,
	outCount,
	roundAt,
	someoneBehind,
	yourRowScroll,
	awayOf,
	nowLabelAt,
	nowLabelsOf,
	roundsOf
} from '$lib/client/drawer/line';
import { en } from '$lib/copy/en';
import type { RunOptions } from '$lib/party/ops';

// ENC-LINE-120 (G-20 §4, §5; H-06 §4): the line's pure parts.

const open = { line: 'yes', people: 'yes' } as const;
const locked = { line: 'locked', people: 'yes' } as const;

test('H-06 §4: an open line lets anyone reorder and remove; a locked one leaves your own song removable', () => {
	expect(canFor(false, open, true)).toEqual({ reorder: 'yes', remove: 'yes', playNext: 'yes', removePerson: 'yes' });
	expect(canFor(false, locked, true)).toMatchObject({ reorder: 'locked', remove: 'locked' });
	expect(canFor(true, locked, true)).toEqual({
		reorder: 'locked',
		remove: 'yes',
		playNext: 'locked',
		removePerson: 'none'
	});
});

test('#5311: a duet you joined is yours to move but its singer’s to take out, so a locked line locks your Remove', () => {
	expect(canFor(true, locked, true, false, false)).toMatchObject({ reorder: 'locked', remove: 'locked' });
	expect(canFor(true, open, false, false, false).remove).toBe('offline');
	expect(canFor(true, locked, true, false, true).remove).toBe('yes');
});

test('proposal 14: someone else’s On deck row has no grip; your own On deck row keeps it', () => {
	expect(canFor(false, open, true, true)).toMatchObject({ reorder: 'none', remove: 'yes' });
	expect(canFor(true, open, true, true).reorder).toBe('yes');
});

test('AR-23: offline nothing reorders, and only your own song can come out (it is queued)', () => {
	expect(canFor(false, open, false)).toEqual({
		reorder: 'offline',
		remove: 'offline',
		playNext: 'offline',
		removePerson: 'offline'
	});
	expect(canFor(true, open, false)).toMatchObject({ reorder: 'offline', remove: 'yes' });
	expect(canMine(true).reorder).toBe('yes');
	expect(canMine(false)).toMatchObject({ reorder: 'offline', remove: 'yes' });
});

const turns = new Map([
	['a', { place: 1, out: false, mine: false }],
	['b', { place: 2, out: false, mine: true }],
	['c', { place: null, out: false, mine: true }],
	['d', { place: 3, out: false, mine: false }],
	['e', { place: null, out: true, mine: true }]
]);

test('G-20 §4 (#5675): Everyone lists every waiting turn, later rounds too; Mine lists yours, stepped-out ones too', () => {
	const order = ['a', 'b', 'c', 'd', 'e'];
	expect(fullLineOf(order, turns)).toEqual(['a', 'b', 'c', 'd']);
	const marks = new Map<number, number>();
	marks.set(2, 2).set(4, 3);
	expect(roundAt(marks, 1)).toBeNull();
	expect(roundAt(marks, 3)).toBe(2);
	expect(roundAt(marks, 5)).toBe(3);
	expect(mineIdsOf(order, turns)).toEqual(['b', 'c', 'e']);
	expect(isOut(['b', 'c'], turns)).toBe(false);
	expect(isOut(['c', 'e'], turns)).toBe(true);
	expect(isOut([], turns)).toBe(false);
	// #4727: a song added after stepping out waits in the line, and the stepped-out one still has Get back in.
	expect(isOut(['b', 'e'], turns)).toBe(true);
	expect(outCount(['b', 'c', 'e'], turns)).toBe(1);
	// #5906: Now's out strip wants every song out; one still in the line is not out.
	expect(allOut(['e'], turns)).toBe(true);
	expect(allOut(['b', 'e'], turns)).toBe(false);
	expect(allOut([], turns)).toBe(false);
});

test('#4739: a stepped-out song has no Move or grip in Mine; its Remove stays', () => {
	expect(canMine(true, true)).toEqual({ reorder: 'none', remove: 'yes', playNext: 'none', removePerson: 'none' });
	expect(canMine(false, true).reorder).toBe('none');
	expect(canMine(true, false).reorder).toBe('yes');
});

type Sub = Parameters<typeof mineSubOf>[0];
const sub = (o: Partial<Sub> = {}) =>
	({ status: 'queued', place: 3, etaMin: 10, round: 1, out: false, duet: null, ...o }) as Sub;

test('G-20 §5: only the next song is numbered; later ones say the round and when', () => {
	expect(mineSubOf(sub(), 1, null)).toBe(en.line.mineAbout(10));
	expect(mineSubOf(sub({ place: 1 }), 1, null)).toBe(en.nowbar.youreNext);
	expect(mineSubOf(sub({ place: null, round: 2, etaMin: 25 }), 1, null)).toBe(en.line.mineNextRound(25));
	expect(mineSubOf(sub({ place: null, round: 3, etaMin: 41 }), 1, null)).toBe(en.line.mineRounds(2, 41));
	// #5160: the box's own figure, or no number at all; never a fixed one.
	expect(mineSubOf(sub({ status: 'preparing' }), 1, null)).toBe('Getting ready');
	expect(mineSubOf(sub({ status: 'preparing', readyMin: 7 }), 1, null)).toBe(en.line.minePrep(7));
	expect(en.line.minePrep(7)).toContain('about 7 min');
	expect(mineSubOf(sub({ status: 'preparing', readyMin: 7, overdue: true }), 1, null)).toBe(en.line.mineSlow);
	expect(mineSubOf(sub({ status: 'preparing', overdue: true }), 1, null)).toBe(en.line.mineSlow);
	expect(mineSubOf(sub({ status: 'held' }), 1, null)).toBe(en.nowbar.held);
	expect(mineSubOf(sub({ status: 'failed' }), 1, null)).toBeUndefined();
	// #5328: your turn whose song failed on stage is `picking`: the Failed row, not "You're next".
	expect(mineSubOf(sub({ status: 'picking', place: 1 }), 1, null)).toBeUndefined();
	expect(mineSubOf(sub({ out: true, place: null }), 1, null)).toBe(en.line.mineOut);
	expect(mineSubOf(sub({ duet: { state: 'invited' } }), 1, 'Mina')).toBe(en.line.mineWaitingFor('Mina'));
	expect(mineSubOf(sub({ duet: { state: 'open' } }), 1, null)).toBe(en.line.mineAbout(10) + en.line.mineOpen);
});

test('D-04: a move deals the waiting turns back into their slots; others stay put; out of range changes nothing', () => {
	// `x` is on stage and keeps its slot.
	const order = ['x', 'a', 'b', 'c'];
	expect(movedLine(order, ['a', 'b', 'c'], 'a', 1)).toEqual(['x', 'b', 'a', 'c']);
	expect(movedLine(order, ['a', 'b', 'c'], 'c', 0)).toEqual(['x', 'c', 'a', 'b']);
	expect(movedLine(order, ['a', 'b', 'c'], 'a', 3)).toEqual(order);
	expect(movedLine(order, ['a', 'b', 'c'], 'zz', 0)).toEqual(order);
});

test('G-21 §6: Let others go first has someone to let by only when someone else waits behind you', () => {
	const row = (mine: boolean) => ({ place: 1, out: false, mine });
	const turns = new Map([
		['m1', row(true)],
		['o1', row(false)],
		['m2', row(true)]
	]);
	expect(someoneBehind(['m1', 'o1', 'm2'], turns, 'm1')).toBe(true);
	// Only your own later song behind you, or nobody: nothing to let by.
	expect(someoneBehind(['o1', 'm1', 'm2'], turns, 'm1')).toBe(false);
	expect(someoneBehind(['o1', 'm2'], turns, 'm2')).toBe(false);
	expect(someoneBehind(['o1'], turns, 'm1')).toBe(false);
});

test('#5463: Wait a turn is one rule for the drawer and /turn: nobody behind says so and sends nothing', () => {
	const turns = new Map([
		['m1', { place: 1 as number | null, out: false, mine: true }],
		['o1', { place: 2 as number | null, out: false, mine: false }]
	]);
	const said: string[] = [];
	const sent: { op: unknown; o: RunOptions }[] = [];
	const run = (op: unknown, o: RunOptions) => (sent.push({ op, o }), 'op1');
	const none = () => undefined;
	const settled = () => {};
	expect(letOthersFirst('o1', { lineOrder: ['m1', 'o1'], turns }, run, (s) => said.push(s))).toBe(false);
	expect(said).toEqual([en.toast.mineLaterNobody]);
	expect(sent).toEqual([]);

	expect(letOthersFirst('m1', { lineOrder: ['m1', 'o1'], turns }, run, (s) => said.push(s), settled)).toBe(true);
	expect(sent[0]!.op).toEqual({ op: 'line.let-others-first', turnId: 'm1' });
	expect(sent[0]!.o.onSettled).toBe(settled);
	expect(sent[0]!.o.refusalCopy!('stale')).toBe(en.toast.mineLaterNobody);
	const message = sent[0]!.o.message as () => string;
	// The toast reads the place once the deltas land: unchanged says nobody could go first.
	expect(message()).toBe(en.toast.mineLaterNobody);
	turns.set('m1', { place: 2, out: false, mine: true });
	expect(message()).toBe(en.toast.mineLater(2));
	// No queue yet (`ops()` null): not sent.
	expect(letOthersFirst('m1', { lineOrder: ['m1', 'o1'], turns }, none, none)).toBe(false);
});

test('the drawer opened at the line scrolls only when your row is out of view: a row short only of its spare, that far; else to mid-sheet', () => {
	// G-20 at theo: Sam 3rd shows with a row to spare, so nothing moves.
	expect(yourRowScroll(400, 40, 0, 650)).toBeNull();
	// Packed: Sam 8th is below the sheet, so it goes to the middle (app.js `scrollPart`).
	expect(yourRowScroll(809, 40, 0, 650)).toBe(484);
	// Whole on screen but without a row to spare (G-20 at theo, a short sheet): only that row's height, so the card and
	// the line's top stay in view (#5385); never past the row's own top.
	expect(yourRowScroll(580, 40, 0, 650)).toBe(10);
	expect(yourRowScroll(10, 40, 0, 60)).toBe(10);
	// Partly below the sheet: to the middle; near the top, never above the start.
	expect(yourRowScroll(120, 40, 0, 100)).toBe(70);
	expect(yourRowScroll(30, 40, 0, 60)).toBe(0);
	// Already scrolled there: in view, so it stays.
	expect(yourRowScroll(809, 40, 484, 650)).toBeNull();
});

// ENC-NGNOW-003 (now.md §1, §5; AT-NOW-05): Now's labels over the line, and how far off a song of yours is.
test('AT-NOW-05: Now labels This round, then each round marker; only orders with rounds get labels', () => {
	const labels = nowLabelsOf(
		new Map([
			[3, 2],
			[6, 3]
		]),
		[1, 1, 1, 2, 2, 2, 3]
	);
	expect([...labels].sort((a, b) => a[0] - b[0])).toEqual([
		[0, en.wide.thisRound],
		[3, 'Round 2'],
		[6, 'Round 3']
	]);
	expect(nowLabelAt(labels, 0)).toBe(en.wide.thisRound);
	expect(nowLabelAt(labels, 5)).toBe('Round 2');
	expect(nowLabelAt(labels, 9)).toBe('Round 3');
	expect(nowLabelsOf(new Map(), null).size).toBe(0);
	const solo = (singerId: string) => ({ singerId, partnerId: null });
	expect(roundsOf([solo('a'), solo('b'), solo('a')], { order: 'fair' })).toEqual([1, 1, 2]);
	expect(roundsOf([solo('a'), solo('a')], { order: 'fcfs' })).toBeNull();
});

test('Now labels one Later past round 5, where the round markers stop, never above the held row', () => {
	const markers = new Map([
		[1, 2],
		[2, 3],
		[3, 4],
		[4, 5]
	]);
	const labels = nowLabelsOf(markers, [1, 2, 3, 4, 5, 6, 7]);
	expect(labels.get(4)).toBe('Round 5');
	expect(labels.get(5)).toBe(en.line.later);
	expect(labels.has(6)).toBe(false);
	expect(nowLabelAt(labels, 6)).toBe(en.line.later);
	// Held at 5: Later goes under it, at the first row past round 5 from there.
	expect(nowLabelsOf(markers, [1, 2, 3, 4, 5, 6, 7], 6).get(6)).toBe(en.line.later);
});

test('a song of yours is next, then "in n songs", and "~" once a round marker is passed', () => {
	const markers = new Map([[3, 2]]);
	expect(awayOf(0, markers)).toBe('next');
	expect(awayOf(1, markers)).toBe('in 1 song');
	expect(awayOf(2, markers)).toBe('in 2 songs');
	expect(awayOf(9, markers)).toBe('in ~9 songs');
	expect(awayOf(4, new Map())).toBe('in 4 songs');
});
