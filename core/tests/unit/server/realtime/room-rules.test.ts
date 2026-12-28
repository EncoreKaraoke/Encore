// #5460: the room's rules, out of the socket handler, as plain functions of the room's data.
import { expect, test } from 'bun:test';
import type { PlaybackState, QueueEntry } from '$lib/contract/core/types';
import type { HostState } from '$lib/contract/roles';
import {
	cheerCap,
	cheererOf,
	hasPendingSongs,
	lastFinishedOf,
	locksEdge,
	onStageOf,
	personRefOf,
	songOverdueOf,
	tonightOf,
	nextHoldWake,
	upAfterOf,
	waitingTurnOf,
	youUpMissedOf,
	youUpPeople,
	youUpStart,
	youUpTurnOf
} from '$lib/server/realtime/room-rules';
import { undoPlanOf } from '$lib/server/realtime/line-undo';
import { phoneRoomOf, withoutEnd } from '$lib/server/realtime/phone-view';
import type { Delta, RoomSnapshot } from '$lib/contract/state';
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
	const failed = makingFactsOf([null, null, null], job('stems', 'failed'), { sec: 240, overdue: false });
	expect(failed.holdEndsAt).toBe(1_000 + FAILED_HOLD_MS);
	expect(failed.facts).toMatchObject({ failedAt: 1_000 });
	// A failed song has no wait to give.
	expect(failed.facts).not.toHaveProperty('readyMin');
	expect(failed.facts.steps.at(-1)).toMatchObject({ job: 'stems', state: 'failed' });
	const again = makingFactsOf([null, job('stems', 'queued'), null], job('stems', 'failed'), undefined);
	expect(again.holdEndsAt).toBeNull();
	expect(again.facts).not.toHaveProperty('failedAt');
	expect(makingFactsOf([job('fetch', 'running', -1), null, null], null, undefined).facts.overdue).toBe(true);
});

test("#5160: T-05's wait is the box's own, as the phone reads it; none when it can't tell, or once overdue", () => {
	const stems = [null, { jobType: 'stems', status: 'running' as const, updatedAt: 1_000, etaSec: 300 }, null];
	const wait = (ready: Parameters<typeof makingFactsOf>[2]) => makingFactsOf(stems, null, ready).facts;
	expect(wait({ sec: 410, overdue: false }).readyMin).toBe(7);
	expect(wait({ sec: 10, overdue: false }).readyMin).toBe(1);
	// No history, no length or no worker: no number at all, never a guess.
	expect(wait({ sec: null, overdue: false })).not.toHaveProperty('readyMin');
	expect(wait(undefined)).not.toHaveProperty('readyMin');
	// A queued song past its promise is overdue on the TV as on the phone, with no wait.
	expect(wait({ sec: null, overdue: true })).toMatchObject({ overdue: true });
	expect(wait({ sec: 600, overdue: true })).not.toHaveProperty('readyMin');
});

test("a missed You're up: to the turn's singer or partner, once per start, never a TV", () => {
	const turn = entry('t1', 'maya', { status: 'playing', partnerId: 'theo' });
	const intro = playback({ currentEntryId: 't1', introUntil: 1 });
	expect(youUpMissedOf([turn], intro, { singerId: 'theo', role: 'phone' })?.id).toBe('t1');
	expect(youUpMissedOf([turn], intro, { singerId: 'maya', role: 'phone', youUpFor: 't1' })).toBeUndefined();
	expect(youUpMissedOf([turn], intro, { singerId: 'maya', role: 'tv' })).toBeUndefined();
	expect(youUpMissedOf([turn], intro, { singerId: 'ana', role: 'phone' })).toBeUndefined();
	expect(youUpMissedOf([turn], playback({ currentEntryId: 't1' }), { singerId: 'maya' })).toBeUndefined();
});

test("#6237: You're up after this goes to the next turn's singer and partner, not whoever sings now", () => {
	const zombie = entry('t1', 'ana', { status: 'playing' });
	const next = entry('t2', 'maya', { partnerId: 'theo' });
	const stage = playback({ currentEntryId: 't1' });
	const night = { lastTurnId: null, ending: false };
	expect(upAfterOf([zombie, next], stage, 't2', night)).toEqual({
		turnId: 't2',
		afterTurnId: 't1',
		to: ['maya', 'theo']
	});
	// Nothing on stage, nothing next, or the night ends after this song (D-39) or is ending (D-23): no one.
	expect(upAfterOf([zombie, next], playback(), 't2', night)).toBeNull();
	expect(upAfterOf([zombie, next], stage, null, night)).toBeNull();
	expect(upAfterOf([zombie, next], stage, 't2', { lastTurnId: 't1', ending: false })).toBeNull();
	expect(upAfterOf([zombie, next], stage, 't2', { lastTurnId: 't2', ending: false })?.turnId).toBe('t2');
	expect(upAfterOf([zombie, next], stage, 't2', { lastTurnId: null, ending: true })).toBeNull();
	// Back to back: Ana sings now and is next too, so only a partner who isn't on stage is told.
	const again = entry('t2', 'ana', { partnerId: 'theo' });
	expect(upAfterOf([zombie, again], stage, 't2', night)?.to).toEqual(['theo']);
	expect(upAfterOf([zombie, { ...again, partnerId: undefined }], stage, 't2', night)).toBeNull();
});

test("a song's remembered key is its newest finished turn; a notice names the person once kept", () => {
	const turns = [
		{ mediaId: 'm1', end: 'finished', keyShift: 1 },
		{ mediaId: 'm1', end: 'finished', keyShift: 2 },
		{ mediaId: 'm1', end: 'skipped', keyShift: 3 },
		{ mediaId: 'm2', end: 'finished', keyShift: 4 }
	];
	expect(lastFinishedOf(turns, 'm1')?.keyShift).toBe(2);
	expect(lastFinishedOf(turns, 'm3')).toBeUndefined();
	expect(personRefOf({ id: 's1', personId: 'p1' })).toEqual({ singerId: 's1', personId: 'p1' });
	expect(personRefOf({ id: 's1', personId: null })).toEqual({ singerId: 's1' });
});

test('a song is overdue when a live step is past its estimate or the box says its turn is late', () => {
	expect(songOverdueOf([{ etaSec: 30 }, null], { overdue: false })).toBe(false);
	expect(songOverdueOf([{ etaSec: -1 }, null], undefined)).toBe(true);
	expect(songOverdueOf([null, { etaSec: null }], { overdue: true })).toBe(true);
	expect(songOverdueOf([], undefined)).toBe(false);
});

test("a line op's Undo: its own, a step-out's on the first turn out, Move us later's, or none", () => {
	const line = [entry('t1', 'ana'), entry('t2', 'maya'), entry('t3', 'maya')];
	expect(undoPlanOf({ op: 'line.move', turnId: 't2' }, {}, line, 'maya')).toEqual({
		kind: 'op',
		op: 'line.move',
		turnId: 't2'
	});
	// #5311: a move that moved nothing has no Undo.
	expect(undoPlanOf({ op: 'line.move', turnId: 't2' }, { moved: false }, line, 'maya')).toBeNull();
	expect(undoPlanOf({ op: 'line.step-out' }, {}, line, 'maya')).toEqual({ kind: 'step-out', turnId: 't2' });
	expect(undoPlanOf({ op: 'line.step-out' }, {}, line, 'theo')).toBeNull();
	expect(undoPlanOf({ op: 'line.let-others-first', turnId: 't1' }, { letThrough: 't2' }, line, 'ana')).toEqual({
		kind: 'intro-later',
		turnId: 't1',
		letThrough: 't2'
	});
	expect(undoPlanOf({ op: 'line.add' }, {}, line, 'ana')).toBeNull();
});

test("a phone's room: cheers name no one, the admin reads isAdmin, and a held end reads as going on", () => {
	const room = {
		me: { singerId: 's1' },
		room: { ended: { at: 'x' }, code: 'PINE42' },
		cheers: { turnId: null, people: 0, counts: {}, recent: [] }
	} as unknown as RoomSnapshot;
	const j = { joined: true };
	expect(phoneRoomOf(room, { ...j, endHeld: false }).room.ended).toEqual({ at: 'x' } as never);
	expect(phoneRoomOf(room, { ...j, endHeld: true }).room.ended).toBeNull();
	expect(phoneRoomOf(room, { ...j, isAdmin: true, endHeld: false }).me).toMatchObject({ isAdmin: true });
	// ENC-NGW-009: the join code is the room's own phones'.
	expect(phoneRoomOf(room, { ...j, endHeld: false }).room.code).toBe('PINE42');
	expect(phoneRoomOf(room, { joined: false, endHeld: false }).room.code).toBe('');
	const d = [
		{ type: 'room.ended' },
		{ type: 'room.patch', patch: { ended: null } },
		{ type: 'room.patch', patch: { ended: null, code: 'AB' } }
	] as unknown as Delta[];
	expect(withoutEnd(d)).toEqual([{ type: 'room.patch', patch: { code: 'AB' } }] as unknown as Delta[]);
});
