// #5460: the room's rules, out of the socket handler, as plain functions of the room's data.
import { expect, test } from 'bun:test';
import type { PlaybackState, QueueEntry } from '$lib/contract/core/types';
import type { HostState } from '$lib/contract/roles';
import {
	cheerCap,
	cheererOf,
	hasPendingSongs,
	locksEdge,
	onStageOf,
	tonightOf,
	nextHoldWake,
	waitingTurnOf,
	youUpPeople,
	youUpStart,
	youUpTurnOf
} from '$lib/server/realtime/room-rules';
import { FAILED_HOLD_MS, makingFactsOf } from '$lib/server/tv/making';

const entry = (id: string, singerId: string, over: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq: 0,
	addedAt: 0,
	...over
});
const playback = (over: Partial<PlaybackState> = {}) => ({ currentEntryId: null, ...over }) as PlaybackState;

test('on stage: the turn and its singer, with a duet partner only once joined; the cap leaves them out', () => {
	const duet = entry('t1', 'maya', { status: 'playing', partnerId: 'theo', duet: { state: 'joined' } });
	const asked = { ...duet, duet: { state: 'invited' as const } };
	expect(onStageOf([duet], playback())).toBeNull();
	expect(onStageOf([duet], playback({ currentEntryId: 't1' }))).toEqual({ turnId: 't1', singerIds: ['maya', 'theo'] });
	expect(onStageOf([asked], playback({ currentEntryId: 't1' }))?.singerIds).toEqual(['maya']);
	expect(cheerCap(['maya', 'theo', 'ana'], { singerIds: ['maya', 'theo'] })).toBe(1);
	expect(cheerCap(['maya', 'ana'], null)).toBe(2);
});

test('a stake in the room is a turn still waiting or playing', () => {
	const line = [entry('a', 'maya', { status: 'done' }), entry('b', 'theo', { status: 'picking' })];
	expect(hasPendingSongs(line, 'maya')).toBe(false);
	expect(hasPendingSongs(line, 'theo')).toBe(true);
	expect(hasPendingSongs([entry('c', 'ana', { status: 'playing' })], 'ana')).toBe(true);
});

test("who counts tonight: after End the night's close, only phones that joined since (#4811)", () => {
	const all = { here: ['old', 'new'], away: ['gone', 'back'] };
	const joined: Record<string, number> = { old: 5, new: 20, gone: 1, back: 10 };
	expect(tonightOf(all, null, (id) => joined[id] ?? null)).toEqual(all);
	expect(tonightOf(all, 10, (id) => joined[id] ?? null)).toEqual({ here: ['new'], away: ['back'] });
	// A singer with no row is kept, as the room has nothing to say they left.
	expect(tonightOf({ here: ['x'], away: [] }, 10, () => null).here).toEqual(['x']);
});

test("You're up: the turn in its intro or started by the TV, to its singer and an accepted partner", () => {
	const turn = entry('t1', 'maya', { partnerId: 'theo' });
	expect(youUpTurnOf([turn], playback({ currentEntryId: 't1', introUntil: 5 } as Partial<PlaybackState>))).toBe(turn);
	expect(youUpTurnOf([turn], playback({ currentEntryId: 't1', startedId: 't1' } as Partial<PlaybackState>))).toBe(turn);
	expect(youUpTurnOf([turn], playback({ currentEntryId: 't1', startedId: 't0' } as Partial<PlaybackState>))).toBe(
		undefined
	);
	expect(youUpPeople(turn)).toEqual(['maya', 'theo']);
	expect(youUpPeople(entry('t2', 'ana'))).toEqual(['ana']);
});

test('a cheer is one key per person, with their first name', () => {
	expect(cheererOf({ id: 's1', personId: 'p1', displayName: 'Maya Lin' })).toEqual({
		key: 'p1',
		by: { singerId: 's1', personId: 'p1' },
		firstName: 'Maya'
	});
	expect(cheererOf({ id: 's2', personId: null, displayName: 'Bo' }).key).toBe('s2');
});

test("the quiet host's locks: an edge only when they open or close, with the notice only over a lock (D-02)", () => {
	const host = (locks: HostState['locks'], all = false) =>
		({ by: { singerId: 'h1' }, since: '', locks, all }) as HostState;
	expect(locksEdge(host(['settings']), true, true, 0)).toBeUndefined();
	expect(locksEdge(host(['settings']), true, false, 0)?.notice).toEqual({
		key: 'notice.open',
		by: { singerId: 'h1' },
		at: new Date(0).toISOString()
	});
	expect(locksEdge(host([]), true, false, 0)).toEqual({ notice: null });
	expect(locksEdge(host([], true), false, true, 0)).toEqual({ notice: null });
	expect(locksEdge(null, true, false, 0)).toEqual({ notice: null });
});

test("You're up in a broadcast: once per start, not again for a skip's Undo, kept until another turn is on", () => {
	const turn = entry('t1', 'maya');
	const line = [turn];
	const intro = playback({ currentEntryId: 't1' });
	const first = youUpStart(line, intro, { intro: true, resumed: false, sent: null });
	expect(first).toEqual({ turn, sentNow: null, sentAfter: 't1' });
	expect(youUpStart(line, intro, { intro: true, resumed: false, sent: 't1' }).turn).toBeUndefined();
	// The TV's confirm of a song the Undo put back is not a new start.
	expect(youUpStart(line, intro, { intro: true, resumed: true, sent: null })).toEqual({
		turn: undefined,
		sentNow: 't1',
		sentAfter: 't1'
	});
	// Past the intro, the start is the TV's: none yet keeps the told start while the same turn is on stage.
	const gap = playback({ currentEntryId: 't1', startedId: null } as Partial<PlaybackState>);
	expect(youUpStart(line, gap, { intro: false, resumed: false, sent: 't1' }).sentAfter).toBe('t1');
	const next = playback({ currentEntryId: 't2', startedId: null } as Partial<PlaybackState>);
	expect(youUpStart(line, next, { intro: false, resumed: false, sent: 't1' }).sentAfter).toBeNull();
	const played = playback({ currentEntryId: 't1', startedId: 't1' } as Partial<PlaybackState>);
	expect(youUpStart(line, played, { intro: false, resumed: false, sent: null }).turn).toBe(turn);
});

test('the waiting turn on a song, and when the room next wakes for a card or the sound test', () => {
	const line = [entry('a', 'maya', { status: 'done' }), entry('b', 'theo')];
	expect(waitingTurnOf(line, 'm1')?.id).toBe('b');
	expect(waitingTurnOf(line, 'm2')).toBeUndefined();
	expect(nextHoldWake(null, null, 0)).toBeNull();
	expect(nextHoldWake(500, 300, 0)).toBe(300);
	expect(nextHoldWake(500, 300, 400)).toBe(500);
	expect(nextHoldWake(null, 100, 100)).toBeNull();
});

test("T-05's facts: a failed step holds until it is queued again, and says when its hold ends", () => {
	const job = (jobType: string, status: string, etaSec: number | null = null) =>
		({ jobType, status, updatedAt: 1_000, etaSec }) as Parameters<typeof makingFactsOf>[0][number] & object;
	const failed = makingFactsOf([null, null, null], job('stems', 'failed'), 4);
	expect(failed.holdEndsAt).toBe(1_000 + FAILED_HOLD_MS);
	expect(failed.facts).toMatchObject({ failedAt: 1_000, usuallyMin: 4 });
	expect(failed.facts.steps.at(-1)).toMatchObject({ job: 'stems', state: 'failed' });
	const again = makingFactsOf([null, job('stems', 'queued'), null], job('stems', 'failed'), null);
	expect(again.holdEndsAt).toBeNull();
	expect(again.facts).not.toHaveProperty('failedAt');
	expect(makingFactsOf([job('fetch', 'running', -1), null, null], null, null).facts.overdue).toBe(true);
});
