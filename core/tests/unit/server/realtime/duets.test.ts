// ENC-API-031 (D-07, OPEN-Q7, DL-OWN-11): duets and partners on the D-01 `cmd` path. Every DuetOp gets an accept and a
// reject, the auth table one reject per row, and the two expiries (2 min, R12; On deck) a turn that plays solo.
import { test, expect, jest } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { eq } from 'drizzle-orm';
import { emitNowPlaying, handlePlayerCommand, handleTelemetry, reconcileOnReady } from '$lib/server/realtime/player';
import { handleQueueCommand, type HubDeps } from '$lib/server/realtime/hub';
import { validateCommand } from '$lib/server/realtime/queue-refusals';
import { isLineOp, runLineCmd, type LineOp } from '$lib/server/realtime/line-cmd';
import { DUET_INVITE_MS, turnRight, turnRole } from '$lib/server/realtime/duet-op';
import { expireDuets } from '$lib/server/realtime/duet-expiry';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { AuthoritativeState } from '$lib/server/state/store';
import { entryOfRow, sqlitePersistence } from '$lib/server/state/persistence-repository';
import { hydrate } from '$lib/server/db/migrate';
import { migratedDb as emptyDb, seedRows } from '$lib/server/db/test-db';
import { performances } from '$lib/server/db/schema';
import { NightLog } from '$lib/server/nights/repository';
import { doLeave, duetsOnLeave } from '$lib/server/singers/leave';
import type { SingersRoomDeps } from '$lib/server/singers/deps';
import type { RoomNotice, ServerFrame } from '$lib/contract/socket';
import { parseRoomOp } from '$lib/contract/ops';
import { EMPTY_SONG_PROFILE, applyOp, isWaiting, type Media, type PublicSinger, type QueueEntry } from '$lib/contract';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const T0 = 1_800_000_000_000;
const PEOPLE = ['maya', 'theo', 'ana', 'bo', 'kai'];
const migratedDb = () =>
	seedRows(emptyDb(), { rooms: ['r1'], people: ['p-ana', 'p-theo'], participants: PEOPLE, media: ['m1'] });

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

let _seq = 0;
const entry = (id: string, singerId: string, over: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq: _seq,
	addedAt: ++_seq,
	...over
});

/** Maya sings; Theo (On deck), Ana, Theo's second and Bo wait. Theo's phone sends unless `as` says otherwise. */
function room() {
	const clock = { t: T0 };
	const state = new AuthoritativeState();
	state.hydrate(
		[entry('maya', 'maya'), entry('theo', 'theo'), entry('ana', 'ana'), entry('theo2', 'theo'), entry('bo', 'bo')],
		null
	);
	const notices: RoomNotice[] = [];
	const told: { to: string; notice: RoomNotice }[] = [];
	const timers: { ms: number; run: () => void }[] = [];
	const base: Omit<HubDeps, 'actorSingerId'> = {
		state,
		publish: () => {},
		// Theo's own turns hold m1, so a new turn of his takes another song (#5329).
		mediaById: new Map(['m1', 'm2', 'm3'].map((id) => [id, media(id)])),
		listOnline: () => PEOPLE,
		listAway: () => [],
		notice: (n) => notices.push(n),
		noticeTo: (to, notice) => told.push({ to, notice }),
		now: () => clock.t,
		setTimer: (ms, run) => timers.push({ ms, run })
	};
	const as = (actorSingerId: string | undefined): HubDeps => ({ ...base, actorSingerId });
	handlePlayerCommand({ cmd: 'play' }, as('maya'));
	return { state, clock, notices, told, timers, as, theo: as('theo') };
}

/** The invite's expiry among the timers; the stage's own (the end watch, the start confirm) run through `setTimer` too. */
const expiries = (timers: { ms: number; run: () => void }[]) => timers.filter((t) => t.ms === DUET_INVITE_MS + 1);

let _op = 0;
/** One cmd as room.ts runs it: applied, then the follow-up every cmd gets (the sweep rides `emitNowPlaying`). */
function run(op: LineOp, deps: HubDeps) {
	const r = runLineCmd(`op-${++_op}`, op, deps, { now: deps.now!() });
	if (r.ok) emitNowPlaying(deps);
	return r;
}
const byId = (state: AuthoritativeState, id: string) => state.entries.find((e) => e.id === id)!;
const waiting = (state: AuthoritativeState) => state.entries.filter(isWaiting).map((e) => e.id);
const OK = { ok: true } as const;
const NOT_YOURS = { ok: false, code: 'not_yours' } as const;
const STALE = { ok: false, code: 'stale' } as const;

// ---- line.add { partner } ---------------------------------------------------------------------------------------------

test('line.add { partner: invite } creates the turn invited, expiring in 2 min; { open } creates it open', () => {
	const { state, theo } = room();
	expect(run({ op: 'line.add', turnId: 't-inv', songId: 'm2', partner: { kind: 'invite', to: 'ana' } }, theo)).toEqual(
		OK
	);
	expect(byId(state, 't-inv').duet).toEqual({
		state: 'invited',
		to: 'ana',
		expiresAt: new Date(T0 + DUET_INVITE_MS).toISOString()
	});
	expect(byId(state, 't-inv').partnerId).toBeUndefined();
	expect(run({ op: 'line.add', turnId: 't-open', songId: 'm3', partner: { kind: 'open' } }, theo)).toEqual(OK);
	expect(byId(state, 't-open').duet).toEqual({ state: 'open' });
});

test('line.add { partner } is judged as duet.invite is: not yourself, not someone who is not here', () => {
	const { theo } = room();
	const ask = (to: string): LineOp => ({
		op: 'line.add',
		turnId: `t-${to}`,
		songId: 'm1',
		partner: { kind: 'invite', to }
	});
	expect(run(ask('theo'), theo)).toEqual({ ok: false, code: 'bad_request' });
	expect(run(ask('ghost'), theo)).toEqual({ ok: false, code: 'bad_request' });
});

test('a re-sent add keeps the server’s duet; an add cannot mint a joined partner', () => {
	const { state, theo } = room();
	run({ op: 'line.add', turnId: 't1', songId: 'm2', partner: { kind: 'open' } }, theo);
	run({ op: 'duet.accept', turnId: 't1' }, { ...theo, actorSingerId: 'ana' });
	expect(run({ op: 'line.add', turnId: 't1', songId: 'm2' }, theo)).toEqual(OK);
	expect(byId(state, 't1')).toMatchObject({ duet: { state: 'joined' }, partnerId: 'ana' });
	const forged = entry('t2', 'theo', { duet: { state: 'joined' }, partnerId: 'bo' });
	expect(validateCommand({ clientOpId: 'forged', op: { op: 'line.add', entry: forged } }, theo)).toBe(
		'invalid duet: joined'
	);
});

// ---- every DuetOp: an accept and a reject through the cmd path; the auth table one reject per row -----------------

test('duet.invite: the singer’s, on a waiting turn; anyone else not_yours', () => {
	const { state, theo, as } = room();
	expect(run({ op: 'duet.invite', turnId: 'theo2', to: 'ana' }, as('ana'))).toEqual(NOT_YOURS);
	expect(run({ op: 'duet.invite', turnId: 'theo2', to: 'ana' }, theo)).toEqual(OK);
	expect(byId(state, 'theo2').duet).toMatchObject({ state: 'invited', to: 'ana' });
	expect(run({ op: 'duet.invite', turnId: 'maya', to: 'ana' }, as('maya'))).toEqual(STALE);
});

test('duet.open: the singer’s; anyone else not_yours', () => {
	const { state, theo, as } = room();
	expect(run({ op: 'duet.open', turnId: 'theo2' }, as('bo'))).toEqual(NOT_YOURS);
	expect(run({ op: 'duet.open', turnId: 'theo2' }, theo)).toEqual(OK);
	expect(byId(state, 'theo2').duet).toEqual({ state: 'open' });
});

test('duet.accept on an invite: only duet.to; anyone else not_yours', () => {
	const { state, theo, as } = room();
	run({ op: 'duet.invite', turnId: 'theo2', to: 'ana' }, theo);
	expect(run({ op: 'duet.accept', turnId: 'theo2' }, as('bo'))).toEqual(NOT_YOURS);
	expect(run({ op: 'duet.accept', turnId: 'theo2' }, as('ana'))).toEqual(OK);
	expect(byId(state, 'theo2')).toMatchObject({ duet: { state: 'joined' }, partnerId: 'ana' });
});

test('duet.decline on an invite: only duet.to; the inviter alone hears “said not this time”, with no reason', () => {
	const { state, theo, as, told, notices } = room();
	run({ op: 'duet.invite', turnId: 'theo2', to: 'ana' }, theo);
	expect(run({ op: 'duet.decline', turnId: 'theo2' }, as('bo'))).toEqual(NOT_YOURS);
	expect(run({ op: 'duet.decline', turnId: 'theo2' }, as('ana'))).toEqual(OK);
	expect(byId(state, 'theo2').duet).toBeNull();
	expect(told.map(({ to, notice }) => ({ to, key: notice.key, by: notice.by, what: notice.what }))).toEqual([
		{ to: 'theo', key: 'notice.duetDeclined', by: { singerId: 'ana' }, what: undefined }
	]);
	expect(notices).toEqual([]);
	// Answered is over: a second decline is stale.
	expect(run({ op: 'duet.decline', turnId: 'theo2' }, as('ana'))).toEqual({ ok: false, code: 'stale' });
});

// ---- duet.ask (#4515): the same song already in the line, asked the other way round ------------------------------

test('duet.ask: anyone but the singer asks a waiting turn with no ask on it; it lapses in 2 min like an invite', () => {
	const { state, theo, as } = room();
	expect(run({ op: 'duet.ask', turnId: 'theo2' }, theo)).toEqual(NOT_YOURS);
	expect(run({ op: 'duet.ask', turnId: 'maya' }, as('ana'))).toEqual(STALE);
	expect(run({ op: 'duet.ask', turnId: 'theo2' }, as('ana'))).toEqual(OK);
	expect(byId(state, 'theo2').duet).toEqual({
		state: 'invited',
		to: 'ana',
		expiresAt: new Date(T0 + DUET_INVITE_MS).toISOString(),
		asked: true
	});
	// One ask at a time: Bo can't ask over Ana's, and an open call is joined with accept, not asked.
	expect(run({ op: 'duet.ask', turnId: 'theo2' }, as('bo'))).toEqual(STALE);
	run({ op: 'duet.open', turnId: 'bo' }, as('bo'));
	expect(run({ op: 'duet.ask', turnId: 'bo' }, as('ana'))).toEqual(STALE);
	// Someone singing now can't ask, as they can't be invited (#5332).
	expect(run({ op: 'duet.ask', turnId: 'ana' }, as('maya'))).toEqual(STALE);
});

test('duet.ask: the singer answers, not the asker; yes makes the asker the partner, in the singer’s place', () => {
	const { state, theo, as } = room();
	const before = waiting(state);
	run({ op: 'duet.ask', turnId: 'theo2' }, as('ana'));
	expect(run({ op: 'duet.accept', turnId: 'theo2' }, as('ana'))).toEqual(NOT_YOURS);
	expect(run({ op: 'duet.accept', turnId: 'theo2' }, as('bo'))).toEqual(NOT_YOURS);
	expect(run({ op: 'duet.accept', turnId: 'theo2' }, theo)).toEqual(OK);
	expect(byId(state, 'theo2')).toMatchObject({ duet: { state: 'joined' }, partnerId: 'ana' });
	// B1: the turn is Theo's, so nothing moves and Ana spends no pick.
	expect(waiting(state)).toEqual(before);
});

test('duet.ask: a no or a lapse ends it and tells the asker; the asker leaving ends it with no word', () => {
	const { state, theo, as, told, clock } = room();
	run({ op: 'duet.ask', turnId: 'theo2' }, as('ana'));
	expect(run({ op: 'duet.decline', turnId: 'theo2' }, as('ana'))).toEqual(NOT_YOURS);
	expect(run({ op: 'duet.decline', turnId: 'theo2' }, theo)).toEqual(OK);
	expect(byId(state, 'theo2').duet).toBeNull();
	run({ op: 'duet.ask', turnId: 'bo' }, as('kai'));
	clock.t += DUET_INVITE_MS;
	emitNowPlaying(theo);
	expect(byId(state, 'bo').duet).toBeNull();
	expect(told.map(({ to, notice }) => ({ to, key: notice.key, by: notice.by }))).toEqual([
		{ to: 'ana', key: 'notice.duetDeclined', by: { singerId: 'theo' } },
		{ to: 'kai', key: 'notice.duetDeclined', by: { singerId: 'bo' } }
	]);
	run({ op: 'duet.ask', turnId: 'theo2' }, as('ana'));
	expect(duetsOnLeave(state.entries, 'ana')).toMatchObject([{ entry: { id: 'theo2' }, notice: null }]);
});

test('duet.ask: the asker takes it back before an answer; the ask is gone and nobody is told', () => {
	const { state, theo, as, told, notices } = room();
	run({ op: 'duet.ask', turnId: 'theo2' }, as('ana'));
	expect(run({ op: 'duet.leave', turnId: 'theo2' }, as('bo'))).toEqual(NOT_YOURS);
	expect(run({ op: 'duet.leave', turnId: 'theo2' }, as('ana'))).toEqual(OK);
	expect(byId(state, 'theo2').duet).toBeNull();
	expect(run({ op: 'duet.accept', turnId: 'theo2' }, theo)).toEqual(STALE);
	expect(told).toEqual([]);
	expect(notices).toEqual([]);
});

test('duet.ask: the singer’s own invite or open call replaces the ask, and the asker hears no', () => {
	const { state, theo, as, told } = room();
	run({ op: 'duet.ask', turnId: 'theo2' }, as('ana'));
	expect(run({ op: 'duet.invite', turnId: 'theo2', to: 'bo' }, theo)).toEqual(OK);
	expect(byId(state, 'theo2').duet).toMatchObject({ state: 'invited', to: 'bo' });
	expect(byId(state, 'theo2').duet?.asked).toBeUndefined();
	run({ op: 'duet.ask', turnId: 'bo' }, as('kai'));
	expect(run({ op: 'duet.open', turnId: 'bo' }, as('bo'))).toEqual(OK);
	// A plain invite replaced by the singer's open call tells nobody: the invitee never asked.
	run({ op: 'duet.open', turnId: 'theo2' }, theo);
	expect(told.map(({ to, notice }) => ({ to, key: notice.key, by: notice.by }))).toEqual([
		{ to: 'ana', key: 'notice.duetDeclined', by: { singerId: 'theo' } },
		{ to: 'kai', key: 'notice.duetDeclined', by: { singerId: 'bo' } }
	]);
});

test('duet.ask: the singer inviting the asker themselves tells them no no', () => {
	const { state, theo, as, told } = room();
	run({ op: 'duet.ask', turnId: 'theo2' }, as('ana'));
	expect(run({ op: 'duet.invite', turnId: 'theo2', to: 'ana' }, theo)).toEqual(OK);
	expect(byId(state, 'theo2').duet).toMatchObject({ state: 'invited', to: 'ana' });
	expect(told).toEqual([]);
});

test('duet.leave as “Sing it solo”: the singer on an invite; anyone else not_yours', () => {
	const { state, theo, as } = room();
	run({ op: 'duet.invite', turnId: 'theo2', to: 'ana' }, theo);
	expect(run({ op: 'duet.leave', turnId: 'theo2' }, as('bo'))).toEqual(NOT_YOURS);
	expect(run({ op: 'duet.leave', turnId: 'theo2' }, theo)).toEqual(OK);
	expect(byId(state, 'theo2')).toMatchObject({ duet: null, partnerId: null, status: 'queued' });
	expect(run({ op: 'duet.leave', turnId: 'theo2' }, theo)).toEqual(STALE);
});

test('duet.leave as “I drop out”: the joined partner; the turn goes solo and the room hears duetSolo', () => {
	const { state, theo, as, notices } = room();
	run({ op: 'duet.open', turnId: 'theo2' }, theo);
	run({ op: 'duet.accept', turnId: 'theo2' }, as('ana'));
	expect(run({ op: 'duet.leave', turnId: 'theo2' }, as('ana'))).toEqual(OK);
	expect(byId(state, 'theo2')).toMatchObject({ duet: null, partnerId: null });
	expect(notices.map((n) => ({ key: n.key, by: n.by }))).toEqual([
		{ key: 'notice.duetSolo', by: { singerId: 'theo' } }
	]);
});

test('DL-BLD-62: no “Sing it solo” over a joined partner: the singer’s duet.leave is stale and changes nothing', () => {
	const { state, theo, as, notices, told } = room();
	run({ op: 'duet.open', turnId: 'theo2' }, theo);
	run({ op: 'duet.accept', turnId: 'theo2' }, as('ana'));
	expect(run({ op: 'duet.leave', turnId: 'theo2' }, theo)).toEqual(STALE);
	expect(byId(state, 'theo2')).toMatchObject({ duet: { state: 'joined' }, partnerId: 'ana' });
	expect(told).toEqual([]);
	expect(notices).toEqual([]);
	// The partner still can: "I drop out".
	expect(run({ op: 'duet.leave', turnId: 'theo2' }, as('ana'))).toEqual(OK);
	expect(byId(state, 'theo2')).toMatchObject({ duet: null, partnerId: null });
});

test('the singer still withdraws an open call nobody took', () => {
	const { state, theo } = room();
	run({ op: 'duet.open', turnId: 'theo2' }, theo);
	expect(run({ op: 'duet.leave', turnId: 'theo2' }, theo)).toEqual(OK);
	expect(byId(state, 'theo2').duet).toBeNull();
});

test('two accepts on an open duet: the first wins, the second gets stale; the singer’s own is not_yours', () => {
	const { state, theo, as } = room();
	run({ op: 'duet.open', turnId: 'theo2' }, theo);
	expect(run({ op: 'duet.accept', turnId: 'theo2' }, theo)).toEqual(NOT_YOURS);
	expect(run({ op: 'duet.accept', turnId: 'theo2' }, as('ana'))).toEqual(OK);
	expect(run({ op: 'duet.accept', turnId: 'theo2' }, as('bo'))).toEqual(STALE);
	expect(byId(state, 'theo2')).toMatchObject({ duet: { state: 'joined' }, partnerId: 'ana' });
});

test('`by` and `expiresAt` are the server’s: a forged value on the old wire is overwritten', () => {
	const { state, clock, as } = room();
	clock.t = T0 + 5_000;
	const theo = as('theo');
	handleQueueCommand(
		{ clientOpId: 'inv', op: { op: 'duet.invite', id: 'theo2', to: 'ana', expiresAt: '2099-01-01T00:00:00.000Z' } },
		theo
	);
	expect(byId(state, 'theo2').duet?.expiresAt).toBe(new Date(T0 + 5_000 + DUET_INVITE_MS).toISOString());
	handleQueueCommand({ clientOpId: 'acc', op: { op: 'duet.accept', id: 'theo2', by: 'kai' } }, as('ana'));
	expect(byId(state, 'theo2').partnerId).toBe('ana');
	expect(validateCommand({ clientOpId: 'exp', op: { op: 'duet.expire', id: 'theo2' } }, theo)).toBe(
		'duet.expire is server-owned'
	);
});

test('the cmd guard and router know every DuetOp', () => {
	for (const op of ['duet.open', 'duet.accept', 'duet.decline', 'duet.leave'] as const) {
		expect(parseRoomOp({ op, turnId: 't' })).toEqual({ op, turnId: 't' });
		expect(isLineOp({ op, turnId: 't' })).toBe(true);
	}
	expect(parseRoomOp({ op: 'duet.invite', turnId: 't' })).toBeNull();
	expect(isLineOp({ op: 'duet.invite', turnId: 't', to: 'ana' })).toBe(true);
});

// ---- a joined partner's rights (D-07 / D-37) --------------------------------------------------------------------------

test('a joined partner’s turn.prefs: a changed keyShift is not_yours; only the guide changed is accepted', () => {
	const { state, theo, as } = room();
	run({ op: 'turn.prefs', turnId: 'theo2', keyShift: 2, guideLevel: null }, theo);
	run({ op: 'duet.invite', turnId: 'theo2', to: 'ana' }, theo);
	const ana = as('ana');
	// Invited is not joined: no rights yet.
	expect(run({ op: 'turn.prefs', turnId: 'theo2', keyShift: 2, guideLevel: 0.5 }, ana)).toEqual(NOT_YOURS);
	run({ op: 'duet.accept', turnId: 'theo2' }, ana);
	expect(run({ op: 'turn.prefs', turnId: 'theo2', keyShift: 3, guideLevel: 0.5 }, ana)).toEqual(NOT_YOURS);
	expect(run({ op: 'turn.prefs', turnId: 'theo2', keyShift: 2, guideLevel: 0.5 }, ana)).toEqual(OK);
	expect(byId(state, 'theo2')).toMatchObject({ keyShift: 2, guideLevel: 0.5 });
	expect(run({ op: 'turn.prefs', turnId: 'theo2', keyShift: 2, guideLevel: 0.5 }, as('bo'))).toEqual(NOT_YOURS);
});

test('turnRight: the partner row has Start, I’m ready and the guide, not the key or End song', () => {
	expect(turnRight('key', 'partner')).toBe(false);
	expect(turnRight('end', 'partner')).toBe(false);
	expect(turnRight('ready', 'partner')).toBe(true);
	expect(turnRight('start', 'partner')).toBe(true);
	expect(turnRight('guide', 'partner')).toBe(true);
	for (const k of ['key', 'end', 'ready', 'start', 'guide'] as const) {
		expect(turnRight(k, 'singer')).toBe(true);
		expect(turnRight(k, null)).toBe(false);
	}
	const e = entry('x', 'theo', { duet: { state: 'invited', to: 'ana' } });
	expect(turnRole(e, 'theo')).toBe('singer');
	expect(turnRole(e, 'ana')).toBeNull();
	expect(turnRole({ ...e, duet: { state: 'joined' }, partnerId: 'ana' }, 'ana')).toBe('partner');
});

// ---- expiry: 2 min (R12) or On deck, whichever is first ----------------------------------------------------------------

test('an invite still pending when its turn reaches On deck expires, the inviter is told, and the turn plays solo', () => {
	const { state, as, told } = room();
	const ana = as('ana');
	expect(run({ op: 'duet.invite', turnId: 'ana', to: 'bo' }, ana)).toEqual(OK);
	// Maya ends, Theo sings, and Ana's turn is On deck.
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, ana);
	expect(state.playback.currentEntryId).toBe('theo');
	expect(byId(state, 'ana')).toMatchObject({ duet: null, partnerId: null });
	expect(told).toEqual([
		{ to: 'ana', notice: expect.objectContaining({ key: 'notice.duetDeclined', by: { singerId: 'bo' } }) }
	]);
	handleTelemetry({ entryId: 'theo', positionSec: 100, ended: true }, ana);
	expect(state.playback.currentEntryId).toBe('ana');
	expect(buildRoomSnapshot(syncOf(state), state.playback, factsOf('ana')).now?.partner).toBeNull();
});

test('an invite nobody answers in 2 minutes expires on its timer (fake clock), and the turn plays solo', () => {
	const { state, clock, theo, as, timers, told } = room();
	expect(run({ op: 'duet.invite', turnId: 'theo2', to: 'ana' }, theo)).toEqual(OK);
	expect(expiries(timers)).toHaveLength(1);
	clock.t = T0 + DUET_INVITE_MS - 1;
	expect(expireDuets(state.entries, clock.t, null)).toEqual([]);
	clock.t = T0 + DUET_INVITE_MS + 1;
	expiries(timers)[0]!.run();
	expect(byId(state, 'theo2')).toMatchObject({ duet: null, partnerId: null, status: 'queued' });
	expect(told.map((t) => t.to)).toEqual(['theo']);
	// Too late to say yes now.
	expect(run({ op: 'duet.accept', turnId: 'theo2' }, as('ana'))).toEqual(STALE);
});

test('an invite made on a turn that lands On deck stays live; its start ends it with the one sentence (DL-BLD-61)', () => {
	const { state, clock, as, theo, told } = room();
	// One song in the room: Maya sings, nobody waits.
	state.hydrate([entry('maya', 'maya')], null);
	handlePlayerCommand({ cmd: 'play' }, as('maya'));
	expect(run({ op: 'line.add', turnId: 'next', songId: 'm1', partner: { kind: 'invite', to: 'ana' } }, theo)).toEqual(
		OK
	);
	// It is On deck at once, and the invite is still Ana's to answer: nobody was told she declined.
	expect(byId(state, 'next').duet).toMatchObject({ state: 'invited', to: 'ana' });
	clock.t = T0 + DUET_INVITE_MS - 1;
	emitNowPlaying(theo);
	expect(byId(state, 'next').duet?.state).toBe('invited');
	expect(told).toEqual([]);
	// Maya ends before Ana answers: Theo sings solo, and Theo alone hears "Ana said not this time."
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, theo);
	expect(byId(state, 'next')).toMatchObject({ status: 'playing', duet: null, partnerId: null });
	expect(told).toEqual([
		{ to: 'theo', notice: expect.objectContaining({ key: 'notice.duetDeclined', by: { singerId: 'ana' } }) }
	]);
});

test('an invite On deck from the start still ends at its 2 minutes, with the one sentence', () => {
	const { state, clock, as, theo, told, timers } = room();
	state.hydrate([entry('maya', 'maya')], null);
	handlePlayerCommand({ cmd: 'play' }, as('maya'));
	run({ op: 'line.add', turnId: 'next', songId: 'm1', partner: { kind: 'invite', to: 'ana' } }, theo);
	clock.t = T0 + DUET_INVITE_MS + 1;
	timers.at(-1)!.run();
	expect(byId(state, 'next').duet).toBeNull();
	expect(told).toEqual([
		{ to: 'theo', notice: expect.objectContaining({ key: 'notice.duetDeclined', by: { singerId: 'ana' } }) }
	]);
});

test('a turn that starts at once with no intro (no phone shows Start) ends its unanswered invite; the inviter is told', () => {
	const { state, theo, told, notices } = room();
	state.hydrate([], null);
	expect(run({ op: 'line.add', turnId: 'solo', songId: 'm1', partner: { kind: 'invite', to: 'ana' } }, theo)).toEqual(
		OK
	);
	// The idle room starts the ready song at once (what the server runs after an add).
	reconcileOnReady(theo);
	expect(byId(state, 'solo')).toMatchObject({ status: 'playing', duet: null, partnerId: null });
	expect(told).toEqual([
		{ to: 'theo', notice: expect.objectContaining({ key: 'notice.duetDeclined', by: { singerId: 'ana' } }) }
	]);
	expect(notices).toEqual([]);
});

/** #5332 nit 16: an idle room whose singer's phone shows Start, and Theo's invite to Ana on the song in its intro. */
function introRoom() {
	const r = room();
	const theo: HubDeps = { ...r.theo, showsStart: (ids) => ids.includes('theo') };
	const ana: HubDeps = { ...theo, actorSingerId: 'ana' };
	r.state.hydrate([], null);
	run({ op: 'line.add', turnId: 'solo', songId: 'm1', partner: { kind: 'invite', to: 'ana' } }, theo);
	reconcileOnReady(theo);
	return { ...r, theo, ana };
}

/** Run `body` on a fake clock: the intro's countdown never fires on its own. */
function inFakeTime(body: () => void): void {
	jest.useFakeTimers();
	try {
		body();
	} finally {
		jest.useRealTimers();
	}
}

test('#5332 nit 16: an invite lives through the intro and ends at the singer’s Start, the inviter told then', () =>
	inFakeTime(() => {
		const { state, theo, told, notices } = introRoom();
		expect(state.playback).toMatchObject({ currentEntryId: 'solo', isPlaying: false });
		expect(byId(state, 'solo')).toMatchObject({ status: 'playing', duet: { state: 'invited', to: 'ana' } });
		// The invitee still sees it: the stage carries the turn's duet.
		const now = buildRoomSnapshot(syncOf(state), state.playback, factsOf('ana')).now;
		expect(now).toMatchObject({ state: 'intro', duet: { state: 'invited', to: 'ana' }, partner: null });
		expect(told).toEqual([]);
		handlePlayerCommand({ cmd: 'play' }, theo);
		expect(state.playback.isPlaying).toBe(true);
		expect(byId(state, 'solo')).toMatchObject({ duet: null, partnerId: null });
		expect(told).toEqual([
			{ to: 'theo', notice: expect.objectContaining({ key: 'notice.duetDeclined', by: { singerId: 'ana' } }) }
		]);
		expect(notices).toEqual([]);
	}));

test('#5332 nit 16: a yes in the intro makes it a joined duet before the song starts; nobody hears a decline', () =>
	inFakeTime(() => {
		const { state, theo, ana, told } = introRoom();
		expect(run({ op: 'duet.accept', turnId: 'solo' }, ana)).toEqual(OK);
		expect(byId(state, 'solo')).toMatchObject({ status: 'playing', duet: { state: 'joined' }, partnerId: 'ana' });
		expect(buildRoomSnapshot(syncOf(state), state.playback, factsOf('ana')).now?.partner).toEqual({ singerId: 'ana' });
		handlePlayerCommand({ cmd: 'play' }, theo);
		expect(byId(state, 'solo')).toMatchObject({ duet: { state: 'joined' }, partnerId: 'ana' });
		expect(told).toEqual([]);
	}));

test('#5332 nit 16: a no in the intro tells the inviter, as a decline in the line does', () =>
	inFakeTime(() => {
		const { state, ana, told } = introRoom();
		expect(run({ op: 'duet.decline', turnId: 'solo' }, ana)).toEqual(OK);
		expect(byId(state, 'solo')).toMatchObject({ status: 'playing', duet: null });
		expect(told.map((t) => [t.to, t.notice.key])).toEqual([['theo', 'notice.duetDeclined']]);
	}));

test('#5332 nit 16: the 2 minutes still end the invite on the song in its intro', () =>
	inFakeTime(() => {
		const { state, clock, ana, told, timers } = introRoom();
		clock.t = T0 + DUET_INVITE_MS - 1;
		emitNowPlaying(ana);
		expect(byId(state, 'solo').duet?.state).toBe('invited');
		expect(told).toEqual([]);
		clock.t = T0 + DUET_INVITE_MS + 1;
		expiries(timers).at(-1)!.run();
		expect(state.playback).toMatchObject({ currentEntryId: 'solo', isPlaying: false });
		expect(byId(state, 'solo')).toMatchObject({ status: 'playing', duet: null, partnerId: null });
		expect(told.map((t) => [t.to, t.notice.key])).toEqual([['theo', 'notice.duetDeclined']]);
		expect(run({ op: 'duet.accept', turnId: 'solo' }, ana)).toEqual(STALE);
	}));

test('an open call nobody took plays solo at its start with no notice: there is no one to name', () => {
	const { state, theo, told } = room();
	state.hydrate([], null);
	run({ op: 'line.add', turnId: 'solo', songId: 'm1', partner: { kind: 'open' } }, theo);
	reconcileOnReady(theo);
	expect(byId(state, 'solo')).toMatchObject({ status: 'playing', duet: null });
	expect(told).toEqual([]);
});

test('expireDuets: On deck ends only an invite that waited off it first', () => {
	const inv = entry('i', 'ana', { duet: { state: 'invited', to: 'bo', expiresAt: new Date(T0 + 1).toISOString() } });
	expect(expireDuets([inv], T0, 'i')).toEqual([]);
	expect(expireDuets([inv], T0, 'i', new Set([`i|${inv.duet!.expiresAt}`]))).toEqual([{ op: 'duet.expire', id: 'i' }]);
	// A later invite on the same turn (a new expiry) is a new one: the old sighting does not count for it.
	expect(expireDuets([inv], T0, 'i', new Set(['i|earlier']))).toEqual([]);
});

test('expireDuets: only an invite expires; an open call stays open until the turn starts, then it is solo', () => {
	const open = entry('o', 'theo', { duet: { state: 'open' } });
	const late = entry('l', 'ana', { duet: { state: 'invited', to: 'bo', expiresAt: new Date(T0).toISOString() } });
	expect(expireDuets([open, late], T0, 'o')).toEqual([{ op: 'duet.expire', id: 'l' }]);
	const started = applyOp([open], { op: 'status', id: 'o', status: 'playing' });
	expect(started[0]).toMatchObject({ status: 'playing', duet: null, partnerId: null });
	const joined = { ...open, duet: { state: 'joined' as const }, partnerId: 'ana' };
	expect(applyOp([joined], { op: 'status', id: 'o', status: 'playing' })[0]).toMatchObject({ partnerId: 'ana' });
});

// ---- OPEN-Q7: it is the inviter's turn ----------------------------------------------------------------------------------

test('OPEN-Q7: the partner’s own next turn keeps its place, under the default queue order', () => {
	const { state, theo, as } = room();
	const before = waiting(state);
	run({ op: 'duet.invite', turnId: 'theo2', to: 'bo' }, theo);
	run({ op: 'duet.accept', turnId: 'theo2' }, as('bo'));
	expect(waiting(state)).toEqual(before);
	// The duet turn is Theo's: it plays where Theo's second turn was, and Bo's own still comes after it.
	const order: string[] = [];
	for (let i = 0; i < 4; i++) {
		handleTelemetry({ entryId: state.playback.currentEntryId!, positionSec: 100, ended: true }, theo);
		order.push(state.playback.currentEntryId!);
	}
	expect(order).toEqual(['theo', 'ana', 'theo2', 'bo']);
});

// ---- snapshots ------------------------------------------------------------------------------------------------------------

const SINGERS: PublicSinger[] = PEOPLE.map((id, i) => ({
	id,
	displayName: id,
	slot: 1,
	color: '#e5484d',
	joinedAt: 1_000 + i
}));
const syncOf = (state: AuthoritativeState): Sync => ({
	type: 'queue:sync',
	rev: state.rev,
	entries: state.entries,
	singers: SINGERS,
	media: [media('m1')],
	online: PEOPLE,
	away: []
});
const factsOf = (viewer: string | undefined) =>
	factsFor({
		roomId: 'r1',
		code: 'ABC123',
		viewer,
		tvStatus: 'ok' as const,
		now: T0,
		cheers: EMPTY_CHEERS,
		started: true,
		canKey: true,
		cap: 20,
		phase: WARMUP,
		recap: nothingSung(PEOPLE.length)
	});

test('the snapshot: partner and duet on the turn; mine for the singer and a joined partner, not an invited one', () => {
	const { state, theo, as } = room();
	run({ op: 'duet.invite', turnId: 'theo2', to: 'ana' }, theo);
	const turn = (viewer: string) =>
		buildRoomSnapshot(syncOf(state), state.playback, factsOf(viewer)).turns.find((t) => t.id === 'theo2')!;
	expect(turn('ana')).toMatchObject({ partner: null, duet: { state: 'invited', to: 'ana' }, mine: false });
	run({ op: 'duet.accept', turnId: 'theo2' }, as('ana'));
	expect(turn('ana')).toMatchObject({ partner: { singerId: 'ana' }, duet: { state: 'joined' }, mine: true });
	expect(turn('theo').mine).toBe(true);
	expect(turn('bo').mine).toBe(false);
});

// ---- the partner or the invitee leaves the room -------------------------------------------------------------------------

test('duetsOnLeave: a joined partner’s duets go solo, an invitee’s invites end; the leaver’s own turns are not here', () => {
	const joined = entry('j', 'theo', { duet: { state: 'joined' }, partnerId: 'ana' });
	const invited = entry('i', 'bo', { duet: { state: 'invited', to: 'ana' } });
	const own = entry('o', 'ana', { duet: { state: 'open' } });
	expect(duetsOnLeave([joined, invited, own], 'ana').map(({ op, notice }) => ({ op, notice }))).toEqual([
		{ op: { op: 'duet.leave', id: 'j', by: 'ana' }, notice: 'solo' },
		{ op: { op: 'duet.expire', id: 'i' }, notice: 'declined' }
	]);
});

test('the partner leaves the room: the turn goes solo with duetSolo; the inviter of an invitee who left hears a decline', () => {
	const state = new AuthoritativeState();
	state.hydrate(
		[
			entry('j', 'theo', { duet: { state: 'joined' }, partnerId: 'ana' }),
			entry('i', 'bo', { duet: { state: 'invited', to: 'ana', expiresAt: new Date(T0 + 60_000).toISOString() } })
		],
		null
	);
	const room: RoomNotice[] = [];
	const toOne: { to: string; frame: ServerFrame }[] = [];
	const app = {
		state,
		activeRoomId: 'r1',
		now: () => T0,
		publish: () => {},
		presence: { forget: () => {} },
		rooms: { host: () => null, invites: { pendingInvite: () => null } },
		outbox: {
			...quietOutbox(),
			roomChanged: (n?: RoomNotice) => void (n && room.push(n)),
			toSinger: (to: string, frame: ServerFrame) => void toOne.push({ to, frame })
		}
	} as unknown as SingersRoomDeps;
	doLeave(app, 'ana');
	expect(state.entries.map((e) => ({ id: e.id, duet: e.duet, partnerId: e.partnerId }))).toEqual([
		{ id: 'j', duet: null, partnerId: null },
		{ id: 'i', duet: null, partnerId: null }
	]);
	expect(room.map((n) => ({ key: n.key, by: n.by, turnId: n.turnId }))).toEqual([
		{ key: 'notice.duetSolo', by: { singerId: 'theo' }, turnId: 'j' }
	]);
	expect(toOne).toEqual([
		{
			to: 'bo',
			frame: {
				t: 'event',
				e: {
					kind: 'notice',
					notice: { key: 'notice.duetDeclined', by: { singerId: 'ana' }, turnId: 'i', at: new Date(T0).toISOString() }
				}
			}
		}
	]);
});

// ---- persistence -------------------------------------------------------------------------------------------------------

test('the duet and partner survive a reboot through their D-07 columns', () => {
	const db = seedRows(migratedDb(), { rooms: ['room1'] });
	const state = new AuthoritativeState(sqlitePersistence(db, 'room1'));
	const expiresAt = new Date(T0 + DUET_INVITE_MS).toISOString();
	state.hydrate(
		[
			entry('a', 'theo', { duet: { state: 'joined' }, partnerId: 'ana' }),
			entry('b', 'bo', { duet: { state: 'invited', to: 'kai', expiresAt } }),
			entry('c', 'maya'),
			entry('d', 'ana', { duet: { state: 'invited', to: 'bo', expiresAt, asked: true } })
		],
		null
	);
	state.flushNow();
	const back = hydrate(db, 'room1').entries.map(entryOfRow);
	expect(back.find((e) => e.id === 'a')).toMatchObject({ duet: { state: 'joined' }, partnerId: 'ana' });
	expect(back.find((e) => e.id === 'b')?.duet).toEqual({ state: 'invited', to: 'kai', expiresAt });
	// #4515: an ask keeps whose it is, so after a restart the singer still answers it.
	expect(back.find((e) => e.id === 'd')?.duet).toEqual({ state: 'invited', to: 'bo', expiresAt, asked: true });
	expect(back.find((e) => e.id === 'c')).toMatchObject({ duet: null, partnerId: null });
});

test('a joined duet’s performance row names its partner', () => {
	const db = migratedDb();
	const log = new NightLog(db);
	const turn = {
		roomId: 'r1',
		singerId: 'theo',
		personId: null,
		mediaId: 'm1',
		entryId: 'e1',
		startedAt: T0,
		endedAt: T0 + 1000,
		end: 'finished' as const,
		keyShift: 0,
		guideLevel: null
	};
	log.record({ ...turn, partnerSingerId: 'ana', partnerPersonId: 'p-ana' }, { keyChanges: 0, cheerers: new Map() });
	log.record({ ...turn, entryId: 'e2' }, { keyChanges: 0, cheerers: new Map() });
	const rows = db.select().from(performances).where(eq(performances.roomId, 'r1')).all();
	expect(rows.map((r) => [r.entryId, r.partnerSingerId, r.partnerPersonId])).toEqual([
		['e1', 'ana', 'p-ana'],
		['e2', null, null]
	]);
	log.forgetPerson('p-ana', ['ana']);
	const partners = db.select({ p: performances.partnerSingerId }).from(performances).all();
	expect(partners.map((r) => r.p)).toEqual([null, null]);
});

const keptTurn = (entryId: string, startedAt: number) => ({
	roomId: 'r1',
	singerId: 'theo',
	personId: 'p-theo',
	mediaId: 'm1',
	entryId,
	startedAt,
	endedAt: startedAt + 60_000,
	end: 'finished' as const,
	keyShift: 0,
	guideLevel: null,
	partnerSingerId: 'ana',
	partnerPersonId: 'p-ana'
});
const partnerCols = (db: ReturnType<typeof migratedDb>) =>
	db
		.select()
		.from(performances)
		.all()
		.map((r) => [r.entryId, r.partnerSingerId, r.partnerPersonId]);

test('#2434: a kept lead’s duet row never stores a partner who opted out; tonight’s recap still counts them', () => {
	const db = migratedDb();
	const log = new NightLog(db);
	log.setRecording(['p-ana'], false, T0);
	log.record(keptTurn('e1', T0), { keyChanges: 0, cheerers: new Map() });
	expect(partnerCols(db)).toEqual([['e1', null, null]]);
	// Counted (never named: the recap hides an opted-out partner) from memory only.
	expect(log.recapTurns('r1', T0)[0]).toMatchObject({ partnerSingerId: 'ana', partnerPersonId: 'p-ana' });
	// A restart forgets the hold: under-counted, never stored.
	expect(new NightLog(db).recapTurns('r1', T0)[0]).toMatchObject({ partnerSingerId: null });
});

test('#2434: opting out clears the partner from rows already written, and Delete me drops the hold', () => {
	const db = migratedDb();
	const log = new NightLog(db);
	log.record(keptTurn('e1', T0), { keyChanges: 0, cheerers: new Map() });
	expect(partnerCols(db)).toEqual([['e1', 'ana', 'p-ana']]);
	log.setRecording(['ana', 'p-ana'], false, T0 + 120_000);
	expect(partnerCols(db)).toEqual([['e1', null, null]]);
	expect(log.recapTurns('r1', T0)[0]).toMatchObject({ partnerSingerId: 'ana' });
	log.forgetPerson('p-ana', ['ana']);
	expect(log.recapTurns('r1', T0)[0]).toMatchObject({ partnerSingerId: null, partnerPersonId: null });
});

test('#2434: Keep me gives the held partner their person, still never on the row', () => {
	const db = migratedDb();
	const log = new NightLog(db);
	// Ana, a guest with no person yet, opted out; Theo keeps his nights.
	log.setRecording(['ana'], false, T0);
	log.record({ ...keptTurn('e1', T0), partnerPersonId: null }, { keyChanges: 0, cheerers: new Map() });
	expect(log.recapTurns('r1', T0)[0]).toMatchObject({ partnerSingerId: 'ana', partnerPersonId: null });
	log.linkPerson('ana', 'p-ana', T0 + 120_000);
	expect(log.recapTurns('r1', T0)[0]).toMatchObject({ partnerSingerId: 'ana', partnerPersonId: 'p-ana' });
	expect(partnerCols(db)).toEqual([['e1', null, null]]);
});

test('#2434, D-35: Delete history keeps your held part in tonight’s duet, so the room’s recap does not move', () => {
	const db = migratedDb();
	const log = new NightLog(db);
	log.setRecording(['ana', 'p-ana'], false, T0);
	log.record(keptTurn('e1', T0), { keyChanges: 0, cheerers: new Map() });
	expect(log.recapTurns('r1', T0)[0]).toMatchObject({ partnerSingerId: 'ana' });
	expect(log.deleteFor({ singerId: 'ana', personId: 'p-ana' }, 'r1', T0 + 1000)).toBe(0);
	expect(log.recapTurns('r1', T0)[0]).toMatchObject({ singerId: 'theo', partnerSingerId: 'ana' });
	expect(partnerCols(db)).toEqual([['e1', null, null]]);
});
