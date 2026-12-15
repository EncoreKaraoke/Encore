// G-28 Sing together's rules (duet.ts): who you can ask, the ask a pick makes, the invite you can answer, and what your
// own duet's change says; and the copy the acceptance tests quote.
import { expect, test } from 'bun:test';
import type { Now, Person, Turn } from '$lib/contract';
import {
	EXPIRY_SLACK_MS,
	acceptRefusal,
	askOf,
	askableTurn,
	askerOf,
	asksAnswered,
	duetChangeOf,
	firstInvite,
	inviteFor,
	ranOutOf,
	turnOrStage,
	watchedAsks,
	watchedDuets,
	whoOf
} from '$lib/client/duet/duet';
import { t } from '$lib/copy';

test('#4980 ruling 4 (G-28 §5): a stale accept is the run-out line alone; another refusal keeps its toast', () => {
	let ran = 0;
	expect(acceptRefusal('stale', () => ran++)).toBeNull();
	expect(ran).toBe(1);
	expect(acceptRefusal('rate_limited', () => ran++)).toBeUndefined();
	expect(ran).toBe(1);
});

const T = Date.parse('2026-12-05T22:40:00Z');
const person = (singerId: string, over: Partial<Person> = {}): Person => ({
	singerId,
	name: singerId,
	firstName: singerId,
	slot: 1,
	here: true,
	away: false,
	isHost: false,
	joinedAt: '2026-12-05T20:00:00.000Z',
	sungTonight: 0,
	...over
});
const turn = (id: string, over: Partial<Turn> = {}): Turn => ({
	id,
	singer: { singerId: 'priya' },
	partner: null,
	duet: null,
	songId: 'islands',
	status: 'queued',
	place: 1,
	etaMin: 4,
	mine: false,
	keyShift: 0,
	guideLevel: 0.35,
	guidePreset: null,
	ready: false,
	retries: 0,
	out: false,
	round: 1,
	...over
});

test('#4515: an ask is answered by the turn’s singer, never by the one who asked, and names the asker', () => {
	const expiresAt = new Date(T + 60_000).toISOString();
	const asked = turn('t1', { duet: { state: 'invited', to: 'sam', asked: true, expiresAt } });
	const turns = new Map([['t1', asked]]);
	expect(inviteFor(turns, 't1', 'sam', T)).toBeNull();
	expect(inviteFor(turns, 't1', 'priya', T)?.id).toBe('t1');
	expect(askerOf(asked)).toBe('sam');
	expect(askerOf(turn('t2', { duet: { state: 'invited', to: 'jo' } }))).toBe('priya');
});

test('#4515: the song sheet asks the earliest turn with the song, someone else’s, duet-free, its singer here', () => {
	const here = (id: string) => id !== 'gone';
	const turns = new Map([
		['a', turn('a', { songId: 'other' })],
		['b', turn('b', { singer: { singerId: 'jo' } })],
		['c', turn('c', { singer: { singerId: 'kai' } })]
	]);
	expect(askableTurn(['a', 'b', 'c'], turns, 'islands', 'sam', here)?.id).toBe('b');
	// Jo singing now, alone or as a partner: core refuses the ask, so the sheet offers Add.
	const onStage = (singerId: string, partner: string | null = null) => ({
		singer: { singerId },
		partner: partner ? { singerId: partner } : null
	});
	expect(askableTurn(['a', 'b'], turns, 'islands', 'sam', here, onStage('jo'))).toBeNull();
	expect(askableTurn(['a', 'b'], turns, 'islands', 'sam', here, onStage('kai', 'jo'))).toBeNull();
	expect(askableTurn(['a', 'b'], turns, 'islands', 'sam', here, onStage('kai'))?.id).toBe('b');
	expect(askableTurn(['a', 'b'], turns, 'islands', 'jo', here)).toBeNull();
	turns.set('b', turn('b', { singer: { singerId: 'jo' }, duet: { state: 'open' } }));
	expect(askableTurn(['b', 'c'], turns, 'islands', 'sam', here)).toBeNull();
	turns.set('b', turn('b', { singer: { singerId: 'gone' } }));
	expect(askableTurn(['b'], turns, 'islands', 'sam', here)).toBeNull();
	expect(askableTurn(['b'], turns, 'islands', undefined, here)).toBeNull();
});

test('#4515: the asker hears yes once their ask’s turn is joined with them as the partner', () => {
	const ask = turn('t1', { duet: { state: 'invited', to: 'sam', asked: true } });
	const first = asksAnswered(new Set(), [ask], 'sam');
	expect([...first.pending]).toEqual(['t1']);
	expect(first.yes).toEqual([]);
	const joined = turn('t1', { duet: { state: 'joined' }, partner: { singerId: 'sam' } });
	expect(asksAnswered(first.pending, [joined], 'sam').yes.map((x) => x.id)).toEqual(['t1']);
	// A duet you never asked for is not a yes to you.
	expect(asksAnswered(new Set(), [joined], 'sam').yes).toEqual([]);
});

test('#5584: an ask whose turn goes on stage is still watched, so a yes in its intro is heard', () => {
	const ask = turn('t1', { duet: { state: 'invited', to: 'sam', asked: true } });
	const first = asksAnswered(new Set(), watchedAsks([ask], null), 'sam');
	const now = (duet: Turn['duet'], partner: Turn['partner']) =>
		({ turnId: 't1', singer: ask.singer, songId: ask.songId, duet, partner }) as Now;
	const intro = asksAnswered(first.pending, watchedAsks([], now(ask.duet, null)), 'sam');
	expect([...intro.pending]).toEqual(['t1']);
	const yes = asksAnswered(intro.pending, watchedAsks([], now({ state: 'joined' }, { singerId: 'sam' })), 'sam');
	expect(yes.yes.map((x) => x.id)).toEqual(['t1']);
	// The turn on stage is listed once, even while the line still holds it.
	expect(watchedAsks([ask], now(ask.duet, null)).map((x) => x.id)).toEqual(['t1']);
});

test('G-28-AT-05: Who with is everyone here but you and whoever is singing, in the room order', () => {
	const people = ['alex', 'theo', 'jo', 'sam', 'gone'].map((id) => person(id, { here: id !== 'gone' }));
	const now = { singer: { singerId: 'theo' }, partner: null };
	expect(whoOf(people, 'sam', now).map((p) => p.singerId)).toEqual(['alex', 'jo']);
	// A duet on stage takes both singers out; nobody on stage leaves only you out.
	expect(
		whoOf(people, 'sam', { singer: { singerId: 'theo' }, partner: { singerId: 'jo' } }).map((p) => p.singerId)
	).toEqual(['alex']);
	expect(whoOf(people, 'sam', null).map((p) => p.singerId)).toEqual(['alex', 'theo', 'jo']);
	// Someone away is still offered (ruling: the prototype's Who with lists them).
	const away = [...people, person('ruth', { away: true })];
	expect(whoOf(away, 'sam', null).map((p) => p.singerId)).toEqual(['alex', 'theo', 'jo', 'ruth']);
	// Nobody else here: the empty state.
	expect(whoOf([person('sam')], 'sam', null)).toEqual([]);
});

test('G-28-AT-06: a person is an invite to them; Open is the open call', () => {
	expect(askOf('priya')).toEqual({ kind: 'invite', to: 'priya' });
	expect(askOf('open')).toEqual({ kind: 'open' });
});

test('an invite is yours to answer only while it is to you and has not run out', () => {
	const live = turn('t1', { duet: { state: 'invited', to: 'sam', expiresAt: new Date(T + 60_000).toISOString() } });
	const turns = new Map([
		['t1', live],
		['t2', turn('t2', { duet: { state: 'invited', to: 'jo' } })],
		['t3', turn('t3', { duet: { state: 'open' } })]
	]);
	expect(inviteFor(turns, 't1', 'sam', T)?.id).toBe('t1');
	expect(inviteFor(turns, 't1', 'sam', T + 60_000)).toBeNull();
	expect(inviteFor(turns, 't2', 'sam', T)).toBeNull();
	expect(inviteFor(turns, 't3', 'sam', T)).toBeNull();
	expect(inviteFor(turns, 'gone', 'sam', T)).toBeNull();
	expect(inviteFor(turns, 't1', undefined, T)).toBeNull();
	// The drawer's banner: the first one in the line's order.
	const both = new Map([...turns, ['t4', turn('t4', { duet: { state: 'invited', to: 'sam' } })]]);
	expect(firstInvite(['t2', 't4', 't1'], both, 'sam')?.id).toBe('t4');
	expect(firstInvite(['t2', 't3'], both, 'sam')).toBeNull();
});

test('#5332 nit 16: the turn on stage in its intro is still an invite to answer, on the sheet and the banner', () => {
	const stage: Now = {
		turnId: 'on',
		singer: { singerId: 'priya' },
		partner: null,
		duet: { state: 'invited', to: 'sam', expiresAt: new Date(T + 60_000).toISOString() },
		songId: 'islands',
		state: 'intro',
		startedAt: null,
		positionSec: 0,
		positionAt: new Date(T).toISOString(),
		durationSec: 200,
		keyShift: 0,
		guideLevel: null,
		lyricsUrl: null,
		canKey: true
	};
	const none = new Map<string, Turn>();
	// It has no place in the line, so the sheet shows no "when".
	expect(inviteFor(none, 'on', 'sam', T, stage)).toEqual({
		id: 'on',
		singer: { singerId: 'priya' },
		songId: 'islands',
		duet: stage.duet!,
		etaMin: null
	});
	// The banner reads the phone's clock: an invite with no end stands in.
	const open = { ...stage, duet: { state: 'invited' as const, to: 'sam' } };
	expect(firstInvite(['t4'], new Map([['t4', turn('t4', { duet: open.duet })]]), 'sam', open)?.id).toBe('on');
	expect(inviteFor(none, 'on', 'jo', T, stage)).toBeNull();
	expect(inviteFor(none, 'on', 'sam', T + 60_000, stage)).toBeNull();
	// Started (core ends it then), or paused out of its intro: nothing to answer.
	expect(inviteFor(none, 'on', 'sam', T, { ...stage, state: 'playing' })).toBeNull();
	expect(firstInvite([], none, 'sam', { ...open, state: 'paused' })).toBeNull();
	// Core's expiry during the intro: the stage went solo at its end, which is a run-out.
	const solo = turnOrStage(none, 'on', { ...stage, duet: undefined });
	expect(ranOutOf(solo, T + 60_000, T + 60_000)).toBe(true);
	expect(turnOrStage(none, 'on', null)).toBeUndefined();
});

test('an invite that went away in its last 2 s ran out only if its turn went solo or is still invited past its end; a join or a removal did not', () => {
	const end = T + 120_000;
	const joined = turn('t1', { partner: { singerId: 'sam' }, duet: { state: 'joined', to: 'sam' } });
	// Joined within the last 2 s (here, or on your other phone): no Not this time.
	expect(ranOutOf(joined, end, end - 1_000)).toBe(false);
	expect(ranOutOf(joined, end, end)).toBe(false);
	// The turn removed: gone, not run out.
	expect(ranOutOf(undefined, end, end - 1_000)).toBe(false);
	// Core's duet.expire: the turn stays and goes solo, at its end.
	expect(ranOutOf(turn('t1'), end, end - EXPIRY_SLACK_MS)).toBe(true);
	expect(ranOutOf(turn('t1'), end, end + 500)).toBe(true);
	// Solo earlier than that is a withdrawal, not a run-out.
	expect(ranOutOf(turn('t1'), end, end - EXPIRY_SLACK_MS - 1)).toBe(false);
	// #5762: still invited past its end (core's expire not here yet): run out, but not before its end.
	const invited = turn('t1', { duet: { state: 'invited', to: 'sam', expiresAt: new Date(end).toISOString() } });
	expect(ranOutOf(invited, end, end)).toBe(true);
	expect(ranOutOf(invited, end, end - 1)).toBe(false);
});

test('your duet joined: an accepted invite says they are in; a claimed open call says who claimed it', () => {
	const joined = { duet: { state: 'joined' as const }, partner: { singerId: 'priya' } };
	expect(duetChangeOf({ duet: { state: 'invited', to: 'priya' } }, joined)).toEqual({ kind: 'in', partnerId: 'priya' });
	expect(duetChangeOf({ duet: { state: 'open' } }, joined)).toEqual({ kind: 'claimed', partnerId: 'priya' });
	// Seen joined already, a first sighting, or not joined: nothing.
	expect(duetChangeOf({ duet: { state: 'joined' } }, joined)).toBeNull();
	expect(duetChangeOf(undefined, joined)).toBeNull();
	expect(duetChangeOf({ duet: { state: 'invited', to: 'priya' } }, { duet: null, partner: null })).toBeNull();
});

test('#5332 nit 16: a yes in your intro tells you they are in, as one to a waiting turn does', () => {
	const stage = (over: Partial<Now>): Now => ({
		turnId: 'on',
		singer: { singerId: 'sam' },
		partner: null,
		duet: { state: 'invited', to: 'priya' },
		songId: 'islands',
		state: 'intro',
		startedAt: null,
		positionSec: 0,
		positionAt: new Date(T).toISOString(),
		durationSec: 200,
		keyShift: 0,
		guideLevel: null,
		lyricsUrl: null,
		canKey: true,
		...over
	});
	const waiting = turn('t1', { singer: { singerId: 'sam' }, mine: true });
	// Your turn going on stage keeps its id, so the invite seen while it waited is the one the intro answers.
	const before = watchedDuets([], stage({}), 'sam');
	expect(before.map((x) => x.id)).toEqual(['on']);
	const after = watchedDuets([waiting], stage({ duet: { state: 'joined' }, partner: { singerId: 'priya' } }), 'sam');
	expect(after.map((x) => x.id)).toEqual(['t1', 'on']);
	expect(duetChangeOf(before[0], after[1])).toEqual({ kind: 'in', partnerId: 'priya' });
	// Someone else's turn on stage, or nobody signed in: only your waiting turns.
	expect(watchedDuets([waiting], stage({ singer: { singerId: 'jo' } }), 'sam').map((x) => x.id)).toEqual(['t1']);
	expect(watchedDuets([waiting], stage({}), undefined).map((x) => x.id)).toEqual(['t1']);
	expect(t.toast.duet.yesNow('Priya')).toBe("You're up with Priya.");
});

test('G-28-AT-06, AT-07: the toasts and the invite read as the spec writes them', () => {
	expect(t.toast.duet.inviteSent('Priya', 'Islands in the Stream')).toBe(
		'Invite sent to Priya. Islands in the Stream is in your songs.'
	);
	expect(t.duet.invite.title('Priya')).toBe('Priya wants to sing with you');
	expect(t.duet.invite.when('Priya', 12).join('4th')).toBe('Priya is 4th in line, about 12 min');
	expect(t.toast.duet.yes('Islands in the Stream', 'Priya', 4)).toBe(
		"You're singing Islands in the Stream with Priya. 4th in line."
	);
});
