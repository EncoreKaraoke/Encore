// ENC-API-138 (D-38): `line.move-mine` reorders your own turns among the places they already hold, and the Undo kinds
// `move-mine` and `swap`. The skip kind is D-05's (playback-cmd.ts).
import { describe, expect, test } from 'bun:test';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import type { HubDeps } from '$lib/server/realtime/hub';
import { runLineCmd, type LineOp } from '$lib/server/realtime/line-cmd';
import { createLineUndo, type UndoableOp } from '$lib/server/realtime/line-undo';
import { createSigner } from '$lib/server/signed-token';
import { AuthoritativeState } from '$lib/server/state/store';
import type { RoomGate } from '$lib/server/rooms/room-gate';
import type { UndoToken } from '$lib/contract/ops';
import { EMPTY_SONG_PROFILE, isWaiting, type Media, type QueueEntry } from '$lib/contract';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

let seq = 0;
const entry = (id: string, singerId: string, over: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq: seq,
	addedAt: ++seq,
	keyShift: 0,
	...over
});

const LOCKED = {
	ok: false,
	code: 'locked',
	host: { by: { singerId: 'alex' }, since: '2026-12-05T22:00:00.000Z', locks: ['line'], all: false }
} as RoomGate;

/** Maya sings; then Theo, Ana, Theo, Jo, Theo wait: Theo's three picks hold places 1, 3 and 5. */
function room(extra: QueueEntry[] = []) {
	const state = new AuthoritativeState();
	state.hydrate(
		[
			entry('maya', 'maya'),
			entry('theo1', 'theo', { keyShift: 2 }),
			entry('ana1', 'ana'),
			entry('theo2', 'theo'),
			entry('jo1', 'jo'),
			entry('theo3', 'theo'),
			...extra
		],
		null
	);
	const gate = { locked: false };
	const deleting = new Set<string>();
	const mediaById = new Map(['m1', 'm2', 'm3'].map((id) => [id, media(id)]));
	const base: Omit<HubDeps, 'actorSingerId'> = {
		state,
		publish: () => {},
		mediaById,
		isDeleting: (id) => deleting.has(id),
		roomGate: (control) => (gate.locked && control === 'line' ? LOCKED : { ok: true })
	};
	const as = (actorSingerId: string | undefined): HubDeps => ({ ...base, actorSingerId });
	handlePlayerCommand({ cmd: 'play' }, as('maya'));
	const now = 1_000_000;
	const undo = createLineUndo(
		createSigner(undefined, () => now),
		() => now
	);
	let op = 0;
	const run = (who: string | undefined, o: LineOp) => runLineCmd(`op-${++op}`, o, as(who), { now });
	/** One op by `who`, as room.ts runs it: the line before, the op, then its token. */
	const act = (
		who: string,
		o: Extract<LineOp, { op: Exclude<UndoableOp, 'line.step-out'> }>
	): UndoToken | undefined => {
		const was = { entries: [...state.entries], nowTurnId: state.playback.currentEntryId, stage: state.stageTurns };
		expect(run(who, o)).toEqual({ ok: true });
		return undo.tokenFor(o.op, o.turnId, was, who);
	};
	const back = (who: string, t: UndoToken) => undo.undo(t, `undo-${++op}`, as(who));
	const line = () =>
		state.entries
			.filter(isWaiting)
			.sort((a, b) => a.rotationSeq - b.rotationSeq)
			.map((e) => e.id);
	const turn = (id: string) => state.entries.find((e) => e.id === id)!;
	return { state, gate, deleting, run, act, back, line, turn };
}

const moveMine = (turnId: string, toMineIndex: number): LineOp => ({ op: 'line.move-mine', turnId, toMineIndex });

describe('line.move-mine: your turns, among your own places', () => {
	test('it permutes your picks among the places they hold, and nobody else moves', () => {
		const r = room();
		expect(r.run('theo', moveMine('theo3', 0))).toEqual({ ok: true });
		expect(r.line()).toEqual(['theo3', 'ana1', 'theo1', 'jo1', 'theo2']);
	});

	test('a host lock on the line does not reach it: your picks are always yours (03 §1.5)', () => {
		const r = room();
		r.gate.locked = true;
		expect(r.run('theo', moveMine('theo1', 2))).toEqual({ ok: true });
		expect(r.line()).toEqual(['theo2', 'ana1', 'theo3', 'jo1', 'theo1']);
	});

	test('the index it already has: acked with nothing applied, so no token and no deltas', () => {
		const r = room();
		const before = r.state.rev;
		expect(r.run('theo', moveMine('theo2', 1))).toEqual({ ok: true, moved: false });
		expect(r.state.rev).toBe(before);
	});

	test('someone else’s turn: not_yours, even for a host with the line unlocked', () => {
		expect(room().run('ana', moveMine('theo1', 1))).toEqual({ ok: false, code: 'not_yours' });
	});

	test('no singer session: not_joined', () => {
		expect(room().run(undefined, moveMine('theo1', 1))).toEqual({ ok: false, code: 'not_joined' });
	});

	test('toMineIndex past your last pick: bad_request', () => {
		expect(room().run('theo', moveMine('theo1', 3))).toEqual({ ok: false, code: 'bad_request' });
	});

	test('a failed (picking) turn has no grip: bad_request with detail.reason failed_turn', () => {
		const r = room([entry('theo4', 'theo', { status: 'picking' })]);
		expect(r.run('theo', moveMine('theo4', 0))).toEqual({
			ok: false,
			code: 'bad_request',
			detail: { reason: 'failed_turn' }
		});
	});

	test('a turn that is gone, or on stage: stale', () => {
		const r = room();
		expect(r.run('theo', moveMine('ghost', 0))).toEqual({ ok: false, code: 'stale' });
		expect(r.run('maya', moveMine('maya', 0))).toEqual({ ok: false, code: 'stale' });
	});
});

describe('Undo move-mine', () => {
	test('puts the turn back after its old previous turn among yours', () => {
		const r = room();
		const token = r.act('theo', { op: 'line.move-mine', turnId: 'theo3', toMineIndex: 0 })!;
		expect(token).toMatchObject({ kind: 'move-mine', turnId: 'theo3', before: { prevId: 'theo2', nextId: null } });
		expect(r.back('theo', token)).toEqual({ ok: true });
		expect(r.line()).toEqual(['theo1', 'ana1', 'theo2', 'jo1', 'theo3']);
	});

	test('both its old neighbours among your turns gone: at the end of your turns', () => {
		const r = room();
		const token = r.act('theo', { op: 'line.move-mine', turnId: 'theo1', toMineIndex: 2 })!;
		expect(token.before).toEqual({ prevId: null, nextId: 'theo2' });
		expect(r.line()).toEqual(['theo2', 'ana1', 'theo3', 'jo1', 'theo1']);
		expect(r.run('theo', { op: 'line.remove', turnId: 'theo2' })).toEqual({ ok: true });
		expect(r.back('theo', token)).toEqual({ ok: true });
		expect(r.line()).toEqual(['ana1', 'theo3', 'jo1', 'theo1']);
	});

	test('only the one who made it: anyone else gets not_yours, the line unlocked or not', () => {
		const r = room();
		const token = r.act('theo', { op: 'line.move-mine', turnId: 'theo3', toMineIndex: 0 })!;
		expect(r.back('ana', token)).toEqual({ ok: false, code: 'not_yours' });
	});

	test('the turn left the line: undo_expired', () => {
		const r = room();
		const token = r.act('theo', { op: 'line.move-mine', turnId: 'theo3', toMineIndex: 0 })!;
		expect(r.run('theo', { op: 'line.remove', turnId: 'theo3' })).toEqual({ ok: true });
		expect(r.back('theo', token)).toEqual({ ok: false, code: 'undo_expired' });
	});
});

describe('Undo swap (G-21, D-11)', () => {
	test('puts the old song back in the turn, with the key it had, in the same place', () => {
		const r = room();
		const token = r.act('theo', { op: 'line.swap', turnId: 'theo1', songId: 'm2' })!;
		expect(token).toMatchObject({ kind: 'swap', turnId: 'theo1', prevSongId: 'm1' });
		expect(r.turn('theo1').mediaId).toBe('m2');
		expect(r.back('theo', token)).toEqual({ ok: true });
		expect(r.turn('theo1')).toMatchObject({ mediaId: 'm1', keyShift: 2 });
		expect(r.line()).toEqual(['theo1', 'ana1', 'theo2', 'jo1', 'theo3']);
	});

	test('someone else may not take your song change back: not_yours', () => {
		const r = room();
		const token = r.act('theo', { op: 'line.swap', turnId: 'theo1', songId: 'm2' })!;
		expect(r.back('ana', token)).toEqual({ ok: false, code: 'not_yours' });
	});

	test('a swap of someone else’s turn carries no token: only your own song change is yours to undo', () => {
		const r = room();
		expect(r.act('ana', { op: 'line.swap', turnId: 'theo1', songId: 'm2' })).toBeUndefined();
	});

	test('the old song failed tonight: no token at all (G-25 §6, #5139), so the toast has no Undo', () => {
		const failed = room([entry('theo4', 'theo', { status: 'picking', mediaId: 'm3' })]);
		expect(failed.act('theo', { op: 'line.swap', turnId: 'theo4', songId: 'm2' })).toBeUndefined();
	});

	test('the old song left the library, or the turn has played: undo_expired', () => {
		const gone = room();
		const fromGone = gone.act('theo', { op: 'line.swap', turnId: 'theo1', songId: 'm2' })!;
		gone.deleting.add('m1');
		expect(gone.back('theo', fromGone)).toEqual({ ok: false, code: 'undo_expired' });

		const played = room();
		const fromPlayed = played.act('theo', { op: 'line.swap', turnId: 'theo1', songId: 'm2' })!;
		played.state.applyQueueOp({ op: 'status', id: 'theo1', status: 'done' });
		expect(played.back('theo', fromPlayed)).toEqual({ ok: false, code: 'undo_expired' });
	});
});
