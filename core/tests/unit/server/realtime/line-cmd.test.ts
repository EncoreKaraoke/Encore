// ENC-API-020 (D-04, D-11): the line RoomOps on the D-01 `cmd` path. Each one is translated onto a hub
// QueueOp and answered with the hub's verdict as a D-01 code; the auth table is D-04's.
import { test, expect } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { at } from '$test';
import { handlePlayerCommand, handleTelemetry } from '$lib/server/realtime/player';
import type { HubDeps } from '$lib/server/realtime/hub';
import { validateCommand } from '$lib/server/realtime/queue-refusals';
import { isLineOp, runLineCmd, toQueueOp, type LineOp } from '$lib/server/realtime/line-cmd';
import { AuthoritativeState } from '$lib/server/state/store';
import type { RoomGate } from '$lib/server/rooms/room-gate';
import type { RoomNotice } from '$lib/contract/socket';
import { buildHubDeps } from '$lib/server/app';
import { parseRoomOp } from '$lib/contract/ops';
import {
	EMPTY_SONG_PROFILE,
	isWaiting,
	type Media,
	type PublicSinger,
	type QueueEntry,
	type QueueOp
} from '$lib/contract';
import { createTvNotices } from '$lib/server/tv/tv-notices';
import { renderTvNotice } from '$lib/copy/en-tv';

const media = (id: string, ready = true): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: ready ? 'ready' : 'none',
	lyricsStatus: 'ready',
	instrumentalRef: ready ? `derived/stems/${id}-instrumental.flac` : undefined,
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

const LOCKED: RoomGate = {
	ok: false,
	code: 'locked',
	host: { by: { singerId: 'alex' }, since: '2026-12-05T22:00:00.000Z', locks: ['line'], all: false }
} as RoomGate;

/** Maya sings; Theo, Ana, Theo's second and Bo wait (or `line`, as [turn, singer]). Turns in `cooking` have a song
 *  still being made. Theo's phone sends, unless `as` says otherwise. */
function room(opts: { as?: string; lineLocked?: boolean; cooking?: string[]; line?: [string, string][] } = {}) {
	const state = new AuthoritativeState();
	const line = opts.line ?? [
		['theo', 'theo'],
		['ana', 'ana'],
		['theo2', 'theo'],
		['bo', 'bo']
	];
	const made = (id: string) => (opts.cooking?.includes(id) ? { mediaId: 'cooking' } : {});
	state.hydrate([entry('maya', 'maya'), ...line.map(([id, singer]) => entry(id, singer, made(id)))], null);
	const notices: RoomNotice[] = [];
	const mediaById = new Map([
		['m1', media('m1')],
		['m2', media('m2')],
		['cooking', media('cooking', false)]
	]);
	const base: Omit<HubDeps, 'actorSingerId'> = {
		state,
		publish: () => {},
		mediaById,
		notice: (n) => notices.push(n),
		roomGate: (control) => (opts.lineLocked && control === 'line' ? LOCKED : { ok: true })
	};
	const as = (actorSingerId: string | undefined): HubDeps => ({ ...base, actorSingerId });
	handlePlayerCommand({ cmd: 'play' }, as('maya'));
	return { state, notices, deps: as(opts.as ?? 'theo'), as };
}
let _op = 0;
const run = (op: LineOp, deps: HubDeps) => runLineCmd(`op-${++_op}`, op, deps, { now: 1_000 });
const waiting = (state: AuthoritativeState) => state.entries.filter(isWaiting).map((e) => e.id);
const byId = (state: AuthoritativeState, id: string) => state.entries.find((e) => e.id === id)!;

// ---- every line RoomOp: one accept and one reject through the cmd path ---------------------------------------------

test('line.add: queued as the session’s singer; an unknown song is refused bad_request', () => {
	const { state, deps } = room();
	expect(run({ op: 'line.add', turnId: 't-new', songId: 'm2', keyShift: 2, guideLevel: 0.5 }, deps)).toEqual({
		ok: true
	});
	expect(byId(state, 't-new')).toMatchObject({ singerId: 'theo', mediaId: 'm2', status: 'queued', keyShift: 2 });
	expect(run({ op: 'line.add', turnId: 't-bad', songId: 'nope' }, deps)).toEqual({ ok: false, code: 'bad_request' });
	expect(run({ op: 'line.add', turnId: 't-anon', songId: 'm2' }, { ...deps, actorSingerId: undefined })).toEqual({
		ok: false,
		code: 'not_joined'
	});
});

test('line.move: reorders the whole line; a turn that is not waiting is stale', () => {
	const { state, deps } = room();
	expect(run({ op: 'line.move', turnId: 'bo', toIndex: 0 }, deps)).toEqual({ ok: true });
	expect(waiting(state)).toEqual(['bo', 'theo', 'ana', 'theo2']);
	expect(run({ op: 'line.move', turnId: 'maya', toIndex: 1 }, deps)).toEqual({ ok: false, code: 'stale' });
	expect(run({ op: 'line.move', turnId: 'ghost', toIndex: 1 }, deps)).toEqual({ ok: false, code: 'stale' });
});

test('line.remove: your own always, someone else’s with an open line; a gone turn is acked (#4603)', () => {
	const { state, deps } = room();
	expect(run({ op: 'line.remove', turnId: 'theo2' }, deps)).toEqual({ ok: true });
	expect(run({ op: 'line.remove', turnId: 'ana' }, deps)).toEqual({ ok: true });
	expect(waiting(state)).toEqual(['theo', 'bo']);
	const rev = state.rev;
	expect(run({ op: 'line.remove', turnId: 'ghost' }, deps)).toEqual({ ok: true });
	expect(state.rev).toBe(rev);
});

test('line.play-next puts the turn first after the turn on stage; the turn on stage is stale', () => {
	const { state, deps } = room();
	expect(state.playback.currentEntryId).toBe('maya');
	expect(run({ op: 'line.play-next', turnId: 'bo' }, deps)).toEqual({ ok: true });
	expect(waiting(state)).toEqual(['bo', 'theo', 'ana', 'theo2']);
	// The stage is untouched, and Bo sings next.
	expect(state.playback.currentEntryId).toBe('maya');
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps);
	expect(state.playback.currentEntryId).toBe('bo');
	expect(run({ op: 'line.play-next', turnId: 'bo' }, deps)).toEqual({ ok: false, code: 'stale' });
});

test("proposal 14, H-07 §6: anyone else's Play next lands right behind the On deck turn, which keeps its spot", () => {
	const { state, as, notices } = room();
	// Theo is On deck (first waiting, ready). Ana plays Bo next: Bo goes second, not in front of Theo.
	expect(run({ op: 'line.play-next', turnId: 'bo' }, as('ana'))).toEqual({ ok: true });
	expect(waiting(state)).toEqual(['theo', 'bo', 'ana', 'theo2']);
	// Already right behind it: acked, nothing moves, and the room hears nothing (#5311).
	const [rev, said] = [state.rev, notices.length];
	expect(run({ op: 'line.play-next', turnId: 'bo' }, as('ana'))).toEqual({ ok: true, moved: false });
	expect(waiting(state)).toEqual(['theo', 'bo', 'ana', 'theo2']);
	expect([state.rev, notices.length]).toEqual([rev, said]);
});

test('#5311: a picking turn can be neither moved nor played next by anyone (failed_turn)', () => {
	const { state, deps } = room();
	state.applyQueueOp({ op: 'status', id: 'ana', status: 'picking' });
	const failed = { ok: false, code: 'bad_request', detail: { reason: 'failed_turn' } } as const;
	expect(run({ op: 'line.move', turnId: 'ana', toIndex: 0 }, deps)).toEqual(failed);
	expect(run({ op: 'line.play-next', turnId: 'ana' }, deps)).toEqual(failed);
});

test('proposal 14: Play next on a turn ahead of the On deck turn lands right behind it, not two back', () => {
	// Theo's song is still being made, so Ana is On deck. Bo plays Theo next: Theo goes right behind Ana.
	const { state, as } = room({ cooking: ['theo'] });
	expect(run({ op: 'line.play-next', turnId: 'theo' }, as('bo'))).toEqual({ ok: true });
	expect(waiting(state)).toEqual(['ana', 'theo', 'theo2', 'bo']);
});

test('proposal 14: from ahead of the held row, N H B C and N H B land N right behind H, as the phone predicts', () => {
	// N's song is still being made, so H is On deck; someone else (C's singer, or Maya on stage) plays N next.
	const four = room({
		cooking: ['n'],
		line: [
			['n', 'nia'],
			['h', 'hal'],
			['b', 'bea'],
			['c', 'cy']
		]
	});
	expect(run({ op: 'line.play-next', turnId: 'n' }, four.as('cy'))).toEqual({ ok: true });
	expect(waiting(four.state)).toEqual(['h', 'n', 'b', 'c']);
	const three = room({
		cooking: ['n'],
		line: [
			['n', 'nia'],
			['h', 'hal'],
			['b', 'bea']
		]
	});
	expect(run({ op: 'line.play-next', turnId: 'n' }, three.as('maya'))).toEqual({ ok: true });
	expect(waiting(three.state)).toEqual(['h', 'n', 'b']);
});

test('line.let-others-first: behind the next someone else’s ready turn; nobody behind is stale; not yours', () => {
	const { state, deps, as } = room();
	expect(run({ op: 'line.let-others-first', turnId: 'theo' }, deps)).toEqual({ ok: true });
	expect(waiting(state)).toEqual(['ana', 'theo', 'theo2', 'bo']);
	expect(byId(state, 'theo').deferred).toBe(true);
	expect(run({ op: 'line.let-others-first', turnId: 'bo' }, as('bo'))).toEqual({ ok: false, code: 'stale' });
	expect(run({ op: 'line.let-others-first', turnId: 'ana' }, deps)).toEqual({ ok: false, code: 'not_yours' });
});

test('line.swap: the same turn, another song, in its place; an unknown song is bad_request', () => {
	const { state, deps } = room();
	expect(run({ op: 'line.swap', turnId: 'theo2', songId: 'm2' }, deps)).toEqual({ ok: true });
	expect(byId(state, 'theo2')).toMatchObject({ mediaId: 'm2', status: 'queued', keyShift: 0, guideLevel: null });
	expect(waiting(state)).toEqual(['theo', 'ana', 'theo2', 'bo']);
	expect(run({ op: 'line.swap', turnId: 'theo2', songId: 'nope' }, deps)).toEqual({ ok: false, code: 'bad_request' });
});

test('line.swap carries the key the singer last finished the song in, when the room knows one', () => {
	const { deps } = room();
	const translated = toQueueOp({ op: 'line.swap', turnId: 'theo2', songId: 'm2' }, deps, {
		now: 0,
		rememberedKey: (singer, song) => (singer === 'theo' && song === 'm2' ? -3 : 0)
	});
	expect(translated).toEqual({
		ok: true,
		op: { op: 'line.swap', id: 'theo2', mediaId: 'm2', keyShift: -3, guideLevel: null }
	});
});

test('turn.prefs: the singer’s own key and guide; someone else’s is not_yours, a bad key bad_request', () => {
	const { state, deps } = room();
	expect(run({ op: 'turn.prefs', turnId: 'theo', keyShift: -2, guideLevel: 0.25 }, deps)).toEqual({ ok: true });
	expect(byId(state, 'theo')).toMatchObject({ keyShift: -2, guideLevel: 0.25 });
	expect(run({ op: 'turn.prefs', turnId: 'ana', keyShift: 0, guideLevel: null }, deps)).toEqual({
		ok: false,
		code: 'not_yours'
	});
	expect(run({ op: 'turn.prefs', turnId: 'theo', keyShift: 99, guideLevel: null }, deps)).toEqual({
		ok: false,
		code: 'bad_request'
	});
});

test('turn.retry: a picking turn back in the line; one that is not picking is stale; refused at 2 retries', () => {
	const { state, deps } = room();
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps); // Theo's song starts
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps); // and fails
	expect(byId(state, 'theo')).toMatchObject({ status: 'picking' });
	expect(run({ op: 'turn.retry', turnId: 'theo' }, deps)).toEqual({ ok: true });
	expect(byId(state, 'theo')).toMatchObject({ status: 'queued', retries: 1 });
	expect(run({ op: 'turn.retry', turnId: 'theo' }, deps)).toEqual({ ok: false, code: 'stale' });
	state.hydrate(
		state.entries.map((e) => (e.id === 'theo' ? { ...e, status: 'picking' as const, retries: 2 } : e)),
		state.playback
	);
	expect(run({ op: 'turn.retry', turnId: 'theo' }, deps)).toEqual({ ok: false, code: 'bad_request' });
	expect(byId(state, 'theo')).toMatchObject({ status: 'picking', retries: 2 });
});

test('turn.for-room: the turn’s singer only, the host included in “anyone else”', () => {
	const { state, deps, as } = room();
	expect(run({ op: 'turn.for-room', turnId: 'theo', on: true }, deps)).toEqual({ ok: true });
	expect(byId(state, 'theo').forRoom).toBe(true);
	// Ana with every room control open (the host's view): still not hers (DL-OWN-05).
	expect(run({ op: 'turn.for-room', turnId: 'theo', on: false }, as('ana'))).toEqual({
		ok: false,
		code: 'not_yours'
	});
	expect(byId(state, 'theo').forRoom).toBe(true);
});

test('turn.surprise rides the `surprise` QueueOp; the singer only', () => {
	const { state, deps, as } = room();
	expect(run({ op: 'turn.surprise', turnId: 'theo2', on: true }, deps)).toEqual({ ok: true });
	expect(byId(state, 'theo2').surprise).toBe(true);
	expect(run({ op: 'turn.surprise', turnId: 'theo2', on: false }, as('ana'))).toEqual({
		ok: false,
		code: 'not_yours'
	});
});

test('the cmd guard knows turn.for-room and turn.surprise; every line op is routed, nothing else is', () => {
	expect(parseRoomOp({ op: 'turn.for-room', turnId: 't', on: true })).toEqual({
		op: 'turn.for-room',
		turnId: 't',
		on: true
	});
	expect(parseRoomOp({ op: 'turn.surprise', turnId: 't', on: 'yes' })).toBeNull();
	expect(isLineOp({ op: 'line.play-next', turnId: 't' })).toBe(true);
	expect(isLineOp({ op: 'line.undo' } as never)).toBe(false);
	expect(isLineOp({ op: 'react', turnId: 't', kind: 'clap' })).toBe(false);
});

test('a resent cmd under the same opId is re-acked, not applied twice', () => {
	const { state, deps } = room();
	const seen = new Set<string>();
	const ledger: HubDeps = {
		...deps,
		seenOp: (id) => (seen.has(id) ? true : (seen.add(id), false)),
		hasOp: (id) => seen.has(id)
	};
	const add: LineOp = { op: 'line.add', turnId: 't-once', songId: 'm2' };
	expect(runLineCmd('same', add, ledger, { now: 0 })).toEqual({ ok: true });
	expect(runLineCmd('same', add, ledger, { now: 0 })).toEqual({ ok: true });
	expect(state.entries.filter((e) => e.id === 't-once')).toHaveLength(1);
});

// ---- the D-04 auth table under a locked line -----------------------------------------------------------------------

test('with `line` locked: line.move and line.play-next of any turn, your own included, reject locked', () => {
	const { state, deps } = room({ lineLocked: true });
	const before = waiting(state);
	for (const turnId of ['theo2', 'ana']) {
		expect(run({ op: 'line.move', turnId, toIndex: 0 }, deps)).toEqual({ ok: false, code: 'locked' });
		expect(run({ op: 'line.play-next', turnId }, deps)).toEqual({ ok: false, code: 'locked' });
	}
	expect(waiting(state)).toEqual(before);
});

test('with `line` locked: removing your own turn and `move` of your own picks succeed; someone else’s remove is locked', () => {
	const { state, deps } = room({ lineLocked: true });
	// `move` has no RoomOp yet (D-38's `line.move-mine`), so it goes in as the old QueueOp it is.
	const move: QueueOp = { op: 'line.move-mine', id: 'theo2', toSeq: 0 };
	expect(validateCommand({ clientOpId: 'mv', op: move }, deps)).toBeNull();
	expect(run({ op: 'line.remove', turnId: 'theo2' }, deps)).toEqual({ ok: true });
	expect(run({ op: 'line.remove', turnId: 'ana' }, deps)).toEqual({ ok: false, code: 'locked' });
	expect(waiting(state)).toEqual(['theo', 'ana', 'bo']);
});

// ---- the old names are gone ------------------------------------------------------------------------------------------

test('`add`, `set-entry-prefs` and `for-room` are unknown ops now, on the old wire as on the new', () => {
	const { deps } = room();
	for (const op of ['add', 'set-entry-prefs', 'for-room', 'remove', 'move-to-index', 'not-yet', 'replace-media'])
		expect(validateCommand({ clientOpId: `old-${op}`, op: { op, id: 'theo' } as unknown as QueueOp }, deps)).toBe(
			`unknown op: ${op}`
		);
	expect(parseRoomOp({ op: 'for-room', turnId: 'theo', on: true })).toBeNull();
});

test('turn.for-room by anyone but the turn’s singer, the host included, rejects not_yours', () => {
	const { deps, as } = room();
	for (const who of ['ana', 'alex'])
		expect(
			run({ op: 'turn.for-room', turnId: 'theo', on: true }, { ...as(who), roomGate: () => ({ ok: true }) })
		).toEqual({ ok: false, code: 'not_yours' });
	expect(run({ op: 'turn.for-room', turnId: 'theo', on: true }, deps)).toEqual({ ok: true });
});

// ---- notice.line -----------------------------------------------------------------------------------------------------

test('notice.line names who moved, removed or played next someone else’s turn; your own turns say nothing', () => {
	const { notices, deps } = room();
	run({ op: 'line.move', turnId: 'theo2', toIndex: 0 }, deps);
	run({ op: 'line.play-next', turnId: 'theo2' }, deps);
	run({ op: 'line.remove', turnId: 'theo2' }, deps);
	expect(notices).toEqual([]);
	// Theo's own turn is the one On deck, so the hold refuses none of his changes.
	expect(run({ op: 'line.move', turnId: 'bo', toIndex: 2 }, deps)).toEqual({ ok: true });
	expect(run({ op: 'line.play-next', turnId: 'bo' }, deps)).toEqual({ ok: true });
	expect(run({ op: 'line.remove', turnId: 'ana' }, deps)).toEqual({ ok: true });
	expect(notices.map(({ key, by, what, turnId }) => ({ key, by, what, turnId }))).toEqual([
		{ key: 'notice.line', by: { singerId: 'theo' }, what: 'move', turnId: 'bo' },
		{ key: 'notice.line', by: { singerId: 'theo' }, what: 'play-next', turnId: 'bo' },
		{ key: 'notice.line', by: { singerId: 'theo' }, what: 'remove', turnId: 'ana' }
	]);
	expect(Number.isNaN(Date.parse(notices[0]!.at))).toBe(false);
	// A refused change tells nobody.
	const locked = room({ lineLocked: true });
	run({ op: 'line.move', turnId: 'ana', toIndex: 0 }, locked.deps);
	expect(locked.notices).toEqual([]);
});

test("#5308: the TV reads whose song it was from the server's own notice, through its held notices", () => {
	const { notices, deps } = room();
	const singers = [
		{ id: 'ana', displayName: 'Ana Lima' },
		{ id: 'bo', displayName: 'Bo' }
	] as PublicSinger[];
	const named = { ...deps, listSingers: () => singers };
	run({ op: 'line.remove', turnId: 'ana' }, named);
	run({ op: 'line.play-next', turnId: 'bo' }, named);
	const tv = createTvNotices(() => 0);
	for (const n of notices) tv.add(n);
	const said = tv.live().map((n) => renderTvNotice(n.key, { by: 'Theo', what: n.what, name: n.name ?? '' }));
	expect(said).toEqual(["Theo moved Bo's song up", "Theo took Ana's song out"]);
});

test('buildHubDeps wires `notice` to the room’s notices, stamped by the room’s clock, with the actor’s person', () => {
	const sent: unknown[] = [];
	const T = Date.parse('2026-12-08T21:00:00Z');
	const app = {
		singers: { byId: (id: string) => (id === 'theo' ? { personId: 'p-theo' } : undefined) },
		outbox: { ...quietOutbox(), roomChanged: (n: RoomNotice) => void sent.push(n) },
		now: () => T
	};
	const deps = buildHubDeps(app as never, { broadcast: () => {}, actorSingerId: 'theo' } as never);
	deps.notice!({ key: 'line', by: { singerId: 'theo', name: 'Theo' }, what: 'move' } as never);
	deps.notice!({ key: 'line', by: { singerId: 'guest', name: 'Sam' }, what: 'move' } as never);
	expect(sent).toEqual([
		{
			key: 'line',
			by: { singerId: 'theo', name: 'Theo', personId: 'p-theo' },
			what: 'move',
			at: new Date(T).toISOString()
		},
		{ key: 'line', by: { singerId: 'guest', name: 'Sam' }, what: 'move', at: new Date(T).toISOString() }
	]);
});

// ---- D-11 in the fixture ---------------------------------------------------------------------------------------------

test('the party fixture has one picking turn, in its place in the line', () => {
	const dir = at('tests/fixtures/party');
	// library.json is the served room's song library (#3020), not a moment.
	const moments = readdirSync(dir)
		.filter((f) => f.endsWith('.json') && f !== 'library.json')
		.map((f) => f.replace(/\.json$/, ''))
		.sort();
	const picking = moments.flatMap((m) => {
		const f = JSON.parse(readFileSync(join(dir, `${m}.json`), 'utf8')) as {
			snapshot: { turns: { id: string; status: string; place: number }[] };
		};
		return f.snapshot.turns.filter((t) => t.status === 'picking').map((t) => ({ m, id: t.id, place: t.place }));
	});
	expect(picking).toEqual([{ m: 'duet', id: 'turn-kai-livin-prayer', place: 2 }]);
});
