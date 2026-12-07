// G-28 Sing together's rules (duet.ts): who you can ask, the ask a pick makes, the invite you can answer, and what your
// own duet's change says; and the copy the acceptance tests quote.
import { expect, test } from 'bun:test';
import type { Person, Turn } from '$lib/contract';
import { askOf, duetChangeOf, firstInvite, inviteFor, whoOf } from '$lib/client/duet/duet';
import { t } from '$lib/copy';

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

test('your duet joined: an accepted invite says they are in; a claimed open call says who claimed it', () => {
	const joined = { duet: { state: 'joined' as const }, partner: { singerId: 'priya' } };
	expect(duetChangeOf({ duet: { state: 'invited', to: 'priya' } }, joined)).toEqual({ kind: 'in', partnerId: 'priya' });
	expect(duetChangeOf({ duet: { state: 'open' } }, joined)).toEqual({ kind: 'claimed', partnerId: 'priya' });
	// Seen joined already, a first sighting, or not joined: nothing.
	expect(duetChangeOf({ duet: { state: 'joined' } }, joined)).toBeNull();
	expect(duetChangeOf(undefined, joined)).toBeNull();
	expect(duetChangeOf({ duet: { state: 'invited', to: 'priya' } }, { duet: null, partner: null })).toBeNull();
});

test('G-28-AT-06, AT-07: the toasts and the invite read as the spec writes them', () => {
	expect(t.toast.duet.inviteSent('Priya', 'Islands in the Stream')).toBe(
		'Invite sent to Priya. Islands in the Stream is in your songs.'
	);
	expect(t.duet.invite.title('Priya')).toBe('Priya wants to sing with you');
	expect(t.duet.invite.when('Priya', 12).join('4th')).toBe(
		"Priya's turn: 4th, in about 12 min. The TV shows who sings which part."
	);
	expect(t.toast.duet.yes('Islands in the Stream', 'Priya', 4)).toBe(
		"You're singing Islands in the Stream with Priya. 4th in line."
	);
});
