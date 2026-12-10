// ENC-API-021 (D-04, QA-15): the signed UndoToken on a move/remove/Play next ack, and `line.undo` applied as the
// inverse against the line as it is now.
import { describe, expect, test } from 'bun:test';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import type { HubDeps } from '$lib/server/realtime/hub';
import { runLineCmd, type LineOp } from '$lib/server/realtime/line-cmd';
import { createLineUndo, LINE_UNDO_MS, undoIndex, type UndoableOp } from '$lib/server/realtime/line-undo';
import { createSigner } from '$lib/server/signed-token';
import { AuthoritativeState } from '$lib/server/state/store';
import type { RoomGate } from '$lib/server/rooms/room-gate';
import type { UndoToken } from '$lib/contract/ops';
import { EMPTY_SONG_PROFILE, isWaiting, type Media, type QueueEntry } from '$lib/contract';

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

let seq = 0;
const entry = (id: string, singerId: string): QueueEntry => ({
	id,
	mediaId: id === 'ana' ? 'm2' : 'm1',
	singerId,
	status: 'queued',
	rotationSeq: seq,
	addedAt: ++seq,
	keyShift: id === 'ana' ? 3 : 0
});

const LOCKED = {
	ok: false,
	code: 'locked',
	host: { by: { singerId: 'alex' }, since: '2026-12-05T22:00:00.000Z', locks: ['line'], all: false }
} as RoomGate;

/** Maya sings; Theo, Ana, Jo and Bo wait. */
function room() {
	const state = new AuthoritativeState();
	state.hydrate(
		[entry('maya', 'maya'), entry('theo', 'theo'), entry('ana', 'ana'), entry('jo', 'jo'), entry('bo', 'bo')],
		null
	);
	const gate = {
		locked: false,
		notJoined: false,
		songsPerGuest: null as 3 | 5 | null,
		banned: new Set<string>(),
		left: new Set<string>()
	};
	const published: unknown[] = [];
	const added: string[] = [];
	/** The worker hooks in call order: `prepare <song> <singer>` and `release <song>`. */
	const hooks: string[] = [];
	const mediaById = new Map(['m1', 'm2', 'm3', 'm4'].map((id) => [id, media(id)]));
	const base: Omit<HubDeps, 'actorSingerId'> = {
		state,
		publish: (e) => void published.push(e),
		mediaById,
		roomGate: (control) =>
			gate.notJoined
				? ({ ok: false, code: 'not_joined' } as RoomGate)
				: gate.locked && control === 'line'
					? LOCKED
					: { ok: true },
		onEntryAdded: (id) => void added.push(id),
		prepareAdd: (id, singerId) => {
			hooks.push(`prepare ${id} ${singerId}`);
			return null;
		},
		onEntryRemoved: (id) => void hooks.push(`release ${id}`),
		bannedShame: (id) => (gate.banned.has(id) ? 'custom' : null),
		inRoom: (id) => !gate.left.has(id),
		getSettings: () =>
			({ room: { songsPerGuest: gate.songsPerGuest } }) as ReturnType<NonNullable<HubDeps['getSettings']>>
	};
	const as = (actorSingerId: string): HubDeps => ({ ...base, actorSingerId });
	handlePlayerCommand({ cmd: 'play' }, as('maya'));
	let now = 1_000_000;
	const clock = { advance: (ms: number) => (now += ms) };
	const undo = createLineUndo(
		createSigner(undefined, () => now),
		() => now
	);
	let op = 0;
	/** One op by `who`, as room.ts runs it: the line before, the op, then its token. */
	const act = (who: string, o: Extract<LineOp, { op: Exclude<UndoableOp, 'line.step-out'> }>): UndoToken => {
		const was = { entries: [...state.entries], nowTurnId: state.playback.currentEntryId, stage: state.stageTurns };
		expect(runLineCmd(`op-${++op}`, o, as(who), { now })).toEqual({ ok: true });
		return undo.tokenFor(o.op, o.turnId, was, who, state.entries)!;
	};
	const undoWith = (t: UndoToken, deps: HubDeps) => undo.undo(t, `undo-${++op}`, deps);
	const back = (who: string, t: UndoToken) => undoWith(t, as(who));
	const line = () =>
		state.entries
			.filter(isWaiting)
			.sort((a, b) => a.rotationSeq - b.rotationSeq)
			.map((e) => e.id);
	return {
		state,
		gate,
		mediaById,
		published,
		added,
		hooks,
		as,
		act,
		back,
		undo,
		undoWith,
		line,
		clock,
		run: runLineCmd,
		now: () => now
	};
}

test('#5131 (G-22-AT-08, G-23-AT-12): Wait a turn carries a move token, and Undo puts the turn back On deck', () => {
	const r = room();
	const t = r.act('theo', { op: 'line.let-others-first', turnId: 'theo' });
	expect(t).toMatchObject({ kind: 'move', turnId: 'theo', before: { prevId: null, nextId: 'ana' } });
	expect(r.line()).toEqual(['ana', 'theo', 'jo', 'bo']);
	expect(r.back('theo', t)).toEqual({ ok: true });
	expect(r.line()).toEqual(['theo', 'ana', 'jo', 'bo']);
});

test('#5331: Undo of Wait a turn clears `deferred`, so the turn is as it was', () => {
	const r = room();
	const deferred = () => r.state.entries.find((e) => e.id === 'theo')?.deferred;
	const t = r.act('theo', { op: 'line.let-others-first', turnId: 'theo' });
	expect(deferred()).toBe(true);
	expect(r.back('theo', t)).toEqual({ ok: true });
	expect(deferred()).toBeUndefined();
});

test("#5341: Wait a turn's Undo puts back every pick of yours it moved, in their order", () => {
	const r = room();
	// Theo's two picks side by side at the front (a step-in or a Play next does this): [theo, theo2, ana, jo, bo].
	const theo = r.state.entries.find((e) => e.id === 'theo')!;
	r.state.applyQueueOp({ op: 'line.add', entry: { ...theo, id: 'theo2', addedAt: 99 } }, { heldId: null });
	r.state.applyQueueOp({ op: 'line.move', id: 'theo2', toIdx: 1 }, { heldId: null });
	expect(r.line()).toEqual(['theo', 'theo2', 'ana', 'jo', 'bo']);
	const t = r.act('theo', { op: 'line.let-others-first', turnId: 'theo' });
	expect(r.line()).toEqual(['ana', 'theo', 'theo2', 'jo', 'bo']);
	expect(t.before).toEqual({ prevId: null, nextId: 'ana' });
	expect(r.state.entries.find((e) => e.id === 'theo')?.deferred).toBe(true);
	// One Undo does both: the block goes back and the turn is no longer deferred (#5331 with #5341).
	expect(r.back('theo', t)).toEqual({ ok: true });
	expect(r.line()).toEqual(['theo', 'theo2', 'ana', 'jo', 'bo']);
	expect(r.state.entries.find((e) => e.id === 'theo')?.deferred).toBeUndefined();
});

describe('the inverse lands against the line as it is now (QA-15)', () => {
	test('remove: back after its old neighbour, with its key, and the song claimed again', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		expect(r.line()).toEqual(['theo', 'jo', 'bo']);
		expect(r.back('theo', t)).toEqual({ ok: true });
		expect(r.line()).toEqual(['theo', 'ana', 'jo', 'bo']);
		expect(r.state.entries.find((e) => e.id === 'ana')!.keyShift).toBe(3);
		expect(r.added).toEqual(['m2']);
	});

	test('remove x neighbour moved: back after the same neighbour, wherever it went', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		// Theo's own move: he is On deck, so nobody else may move him.
		r.act('theo', { op: 'line.move', turnId: 'theo', toIndex: 2 });
		expect(r.line()).toEqual(['jo', 'bo', 'theo']);
		r.back('theo', t);
		expect(r.line()).toEqual(['jo', 'bo', 'theo', 'ana']);
	});

	test('remove x previous neighbour removed: before the next one', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		r.act('theo', { op: 'line.remove', turnId: 'theo' });
		r.back('theo', t);
		expect(r.line()).toEqual(['ana', 'jo', 'bo']);
	});

	test('remove x both neighbours gone: at the end', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		r.act('theo', { op: 'line.remove', turnId: 'theo' });
		r.act('jo', { op: 'line.remove', turnId: 'jo' });
		r.back('theo', t);
		expect(r.line()).toEqual(['bo', 'ana']);
	});

	test('move: back beside the same neighbour', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.move', turnId: 'bo', toIndex: 0 });
		expect(r.line()).toEqual(['bo', 'theo', 'ana', 'jo']);
		r.back('theo', t);
		expect(r.line()).toEqual(['theo', 'ana', 'jo', 'bo']);
	});

	test('move x neighbour moved: back after it, where it is now', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.move', turnId: 'ana', toIndex: 3 });
		r.act('theo', { op: 'line.move', turnId: 'theo', toIndex: 2 });
		expect(r.line()).toEqual(['jo', 'bo', 'theo', 'ana']);
		r.back('theo', t);
		expect(r.line()).toEqual(['jo', 'bo', 'theo', 'ana']);
	});

	test('move x previous neighbour removed: before the next one', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.move', turnId: 'jo', toIndex: 0 });
		r.act('ana', { op: 'line.remove', turnId: 'ana' });
		r.back('theo', t);
		expect(r.line()).toEqual(['theo', 'jo', 'bo']);
	});

	test('play-next: back after its old neighbour', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.play-next', turnId: 'bo' });
		expect(r.line()[0]).toBe('bo');
		r.back('theo', t);
		expect(r.line()).toEqual(['theo', 'ana', 'jo', 'bo']);
	});

	test('play-next x neighbour removed: at the end when it had no next', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.play-next', turnId: 'bo' });
		r.act('jo', { op: 'line.remove', turnId: 'jo' });
		r.back('theo', t);
		expect(r.line()).toEqual(['theo', 'ana', 'bo']);
	});

	// A neighbour that played changed the stage, so it is this case too.
	for (const kind of ['line.remove', 'line.move', 'line.play-next'] as const)
		test(`${kind} x song changed: undo_expired`, () => {
			const r = room();
			const o = kind === 'line.move' ? { op: kind, turnId: 'bo', toIndex: 0 } : { op: kind, turnId: 'jo' };
			const t = r.act('theo', o as Extract<LineOp, { op: Exclude<UndoableOp, 'line.step-out'> }>);
			handlePlayerCommand({ cmd: 'skip', entryId: 'maya' }, r.as('maya'));
			expect(r.state.playback.currentEntryId).not.toBe('maya');
			expect(r.back('theo', t)).toEqual({ ok: false, code: 'undo_expired' });
		});

	test('move x the turn removed by someone else: undo_expired', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.move', turnId: 'theo', toIndex: 1 });
		r.act('ana', { op: 'line.remove', turnId: 'theo' });
		expect(r.back('theo', t)).toEqual({ ok: false, code: 'undo_expired' });
	});
});

describe('a removed turn back is a turn again (#2418 review)', () => {
	test('its song deleted from the library since: undo_expired, nothing restored', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		r.mediaById.delete('m2');
		expect(r.back('theo', t)).toEqual({ ok: false, code: 'undo_expired' });
		expect(r.line()).toEqual(['theo', 'jo', 'bo']);
		expect(r.added).toEqual([]);
	});

	test('remove, then add, then undo cannot leave a singer past songs per guest', () => {
		const r = room();
		r.gate.songsPerGuest = 3;
		// Each a song of its own: one singer never holds a song twice (#5329).
		const add = (id: string, songId: string) =>
			expect(r.run(`add-${id}`, { op: 'line.add', turnId: id, songId }, r.as('theo'), { now: r.now() })).toEqual({
				ok: true
			});
		add('theo2', 'm2');
		add('theo3', 'm3');
		const t = r.act('theo', { op: 'line.remove', turnId: 'theo2' });
		add('theo4', 'm4');
		expect(r.back('theo', t)).toEqual({ ok: false, code: 'pick_limit' });
		expect(r.line().filter((id) => id.startsWith('theo'))).toEqual(['theo', 'theo3', 'theo4']);
		// Under the limit again, the same token still works: a refusal does not spend it.
		r.act('theo', { op: 'line.remove', turnId: 'theo4' });
		expect(r.back('theo', t)).toEqual({ ok: true });
		expect(r.line().filter((id) => id.startsWith('theo'))).toHaveLength(3);
	});

	test('its song banned since: refused, nothing restored (D-49)', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		r.gate.banned.add('m2');
		expect(r.back('theo', t)).toEqual({ ok: false, code: 'undo_expired' });
		expect(r.line()).toEqual(['theo', 'jo', 'bo']);
	});

	test('its singer left the room since: refused, nothing restored (#4602)', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		r.gate.left.add('ana');
		expect(r.back('theo', t)).toEqual({ ok: false, code: 'undo_expired' });
		expect(r.line()).toEqual(['theo', 'jo', 'bo']);
		expect(r.added).toEqual([]);
	});

	test('the night closed since: refused, nothing restored (#4602)', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		r.state.closeStage();
		expect(r.back('theo', t)).toEqual({ ok: false, code: 'undo_expired' });
		expect(r.line()).toEqual(['theo', 'jo', 'bo']);
	});
});

describe('the turn back files its song again, as an add does (#4706)', () => {
	test("remove: the song is made again for the turn's singer, with nothing released", () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		r.hooks.length = 0;
		expect(r.back('theo', t)).toEqual({ ok: true });
		expect(r.hooks).toEqual(['prepare m2 ana']);
	});

	test('#5139 (G-25 §6): a failed turn swapped to another song signs no token, so its toast has no Undo', () => {
		const r = room();
		const was = {
			entries: r.state.entries.map((e) => (e.id === 'theo' ? { ...e, status: 'picking' as const } : e)),
			nowTurnId: r.state.playback.currentEntryId,
			stage: r.state.stageTurns
		};
		expect(r.undo.tokenFor('line.swap', 'theo', was, 'theo')).toBeUndefined();
		expect(r.undo.tokenFor('line.swap', 'theo', { ...was, entries: r.state.entries }, 'theo')).toBeDefined();
	});

	test('swap: the song swapped to is released, and the song back is made again', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.swap', turnId: 'theo', songId: 'm2' });
		r.hooks.length = 0;
		expect(r.back('theo', t)).toEqual({ ok: true });
		expect(r.hooks).toEqual(['prepare m1 theo', 'release m2']);
		expect(r.added).toContain('m1');
	});

	// The singer's cap (`prepareTurn`'s over-limit with a maker in the room) refuses the turn back as it refuses an add.
	const OVER_CAP = { error: 'you already have 2 songs processing — wait for one to finish', reason: 'over-limit' };
	const REFUSED = { ok: false, code: 'bad_request', reason: OVER_CAP.error, detail: { reason: 'over-limit' } } as const;

	test("remove past the singer's cap: refused as an add is, nothing restored, the token kept", () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		expect(r.undoWith(t, { ...r.as('theo'), prepareAdd: () => OVER_CAP })).toEqual(REFUSED);
		expect(r.line()).toEqual(['theo', 'jo', 'bo']);
		expect(r.added).toEqual([]);
		// Under the cap again, the same token still works.
		expect(r.back('theo', t)).toEqual({ ok: true });
		expect(r.line()).toEqual(['theo', 'ana', 'jo', 'bo']);
	});

	test("swap past the singer's cap: refused, the turn keeps its new song and nothing is released", () => {
		const r = room();
		const t = r.act('theo', { op: 'line.swap', turnId: 'theo', songId: 'm2' });
		r.hooks.length = 0;
		expect(r.undoWith(t, { ...r.as('theo'), prepareAdd: () => OVER_CAP })).toEqual(REFUSED);
		expect(r.state.entries.find((e) => e.id === 'theo')!.mediaId).toBe('m2');
		expect(r.hooks).toEqual([]);
	});
});

test("#4728: someone else's swap files the new song for the turn's singer, under their cap", () => {
	const r = room();
	r.hooks.length = 0;
	expect(r.run('op-swap', { op: 'line.swap', turnId: 'theo', songId: 'm2' }, r.as('jo'), { now: r.now() })).toEqual({
		ok: true
	});
	expect(r.hooks).toEqual(['prepare m2 theo', 'release m1']);
});

// The host has no way past this either: no host check reaches an own-kind Undo, so Bo stands for anyone else.
test("a swap's Undo is the singer's alone: none for someone else's swap, and nobody else spends the singer's", () => {
	const r = room();
	// Bo swaps Theo's turn: no token is minted for it.
	const was = { entries: [...r.state.entries], nowTurnId: r.state.playback.currentEntryId, stage: r.state.stageTurns };
	expect(r.run('op-bo', { op: 'line.swap', turnId: 'theo', songId: 'm2' }, r.as('bo'), { now: r.now() })).toEqual({
		ok: true
	});
	expect(r.undo.tokenFor('line.swap', 'theo', was, 'bo')).toBeUndefined();
	// Theo's own swap back has a token, and only Theo may use it: nothing is filed under anyone else.
	const t = r.act('theo', { op: 'line.swap', turnId: 'theo', songId: 'm1' });
	r.hooks.length = 0;
	expect(r.back('bo', t)).toEqual({ ok: false, code: 'not_yours' });
	expect(r.hooks).toEqual([]);
	expect(r.back('theo', t)).toEqual({ ok: true });
	expect(r.hooks[0]).toBe('prepare m2 theo');
});

describe('a swap undone never brings back a banned song (D-49)', () => {
	test('the song swapped away from banned since: refused, the turn keeps its new song', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.swap', turnId: 'theo', songId: 'm2' });
		r.gate.banned.add('m1');
		expect(r.back('theo', t)).toEqual({ ok: false, code: 'undo_expired' });
		expect(r.state.entries.find((e) => e.id === 'theo')!.mediaId).toBe('m2');
	});
});

describe('the token', () => {
	test('a forged token is rejected, and so is one edited after signing', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		const other = createSigner().sign('line-undo', { kind: 'remove', turnId: 'ana' }, LINE_UNDO_MS);
		expect(r.back('theo', { ...t, id: other })).toEqual({ ok: false, code: 'undo_expired' });
		expect(r.back('theo', { ...t, id: `${t.id}x` })).toEqual({ ok: false, code: 'undo_expired' });
		expect(r.line()).toEqual(['theo', 'jo', 'bo']);
		// The fields beside `id` are not trusted: only what was signed is applied.
		expect(r.back('theo', { ...t, turnId: 'jo', before: { prevId: null, nextId: null } })).toEqual({ ok: true });
		expect(r.line()).toEqual(['theo', 'ana', 'jo', 'bo']);
	});

	test('single use, and gone after 10 min', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.move', turnId: 'bo', toIndex: 0 });
		expect(r.back('theo', t)).toEqual({ ok: true });
		expect(r.back('theo', t)).toEqual({ ok: false, code: 'undo_expired' });
		const late = r.act('theo', { op: 'line.move', turnId: 'bo', toIndex: 0 });
		r.clock.advance(LINE_UNDO_MS);
		expect(r.back('theo', late)).toEqual({ ok: false, code: 'undo_expired' });
	});

	test('carries ids only, and expires 10 min out', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		expect(t).toMatchObject({
			kind: 'remove',
			turnId: 'ana',
			before: { prevId: 'theo', nextId: 'jo' },
			epochNowTurnId: 'maya'
		});
		const body = JSON.parse(Buffer.from(t.id.split('.')[0]!, 'base64url').toString('utf8'));
		expect(body.data).toEqual({
			kind: 'remove',
			turnId: 'ana',
			before: { prevId: 'theo', nextId: 'jo' },
			epochNowTurnId: 'maya',
			stage: r.state.stageTurns,
			by: 'theo'
		});
		expect(Date.parse(t.expiresAt) - 1_000_000).toBe(LINE_UNDO_MS);
	});

	test('the one who made it may undo under a locked line; anyone else needs the line', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.move', turnId: 'bo', toIndex: 0 });
		r.gate.locked = true;
		expect(r.back('jo', t)).toEqual({ ok: false, code: 'locked' });
		expect(r.back('theo', t)).toEqual({ ok: true });
		r.gate.locked = false;
		const t2 = r.act('theo', { op: 'line.move', turnId: 'bo', toIndex: 0 });
		expect(r.back('jo', t2)).toEqual({ ok: true });
	});

	test('#3956: an Undo the room gate refuses for not being joined answers not_joined, read off its code', () => {
		const r = room();
		const t = r.act('theo', { op: 'line.move', turnId: 'bo', toIndex: 0 });
		r.gate.notJoined = true;
		expect(r.back('jo', t)).toEqual({ ok: false, code: 'not_joined' });
	});

	test('no token for the turn on stage: removing it is a skip (D-05)', () => {
		const r = room();
		const was = { entries: [...r.state.entries], nowTurnId: 'maya', stage: r.state.stageTurns };
		expect(createLineUndo(createSigner(), Date.now).tokenFor('line.remove', 'maya', was, 'maya')).toBeUndefined();
	});
});

describe('a stepped-out turn (#4848, #4849)', () => {
	const step = (r: ReturnType<typeof room>, who: string, o: 'line.step-out' | 'line.step-in') =>
		expect(r.run(`step-${who}-${o}`, { op: o }, r.as(who), { now: r.now() })).toEqual({ ok: true });
	const inLineNow = (r: ReturnType<typeof room>) =>
		r.state.entries
			.filter((e) => isWaiting(e) && !e.outAt)
			.sort((a, b) => a.rotationSeq - b.rotationSeq)
			.map((e) => e.id);

	test('#4848: Not yet with a stepped-out turn ahead of the one it lets through still lets someone else go first', () => {
		const r = room();
		expect(
			r.run('add-theo2', { op: 'line.add', turnId: 'theo2', songId: 'm3' }, r.as('theo'), { now: r.now() })
		).toEqual({
			ok: true
		});
		step(r, 'ana', 'line.step-out');
		r.act('theo', { op: 'line.move', turnId: 'theo2', toIndex: 1 });
		expect(inLineNow(r)).toEqual(['theo', 'theo2', 'jo', 'bo']);
		expect(r.run('not-yet', { op: 'line.let-others-first', turnId: 'theo' }, r.as('theo'), { now: r.now() })).toEqual({
			ok: true
		});
		expect(inLineNow(r)).toEqual(['jo', 'theo', 'theo2', 'bo']);
	});

	test('#4848: Move and Play next of a stepped-out turn are stale, with no notice', () => {
		const r = room();
		step(r, 'jo', 'line.step-out');
		const before = r.published.length;
		for (const o of [
			{ op: 'line.move', turnId: 'jo', toIndex: 0 },
			{ op: 'line.play-next', turnId: 'jo' }
		] as const)
			expect(r.run(`op-${o.op}`, o, r.as('theo'), { now: r.now() })).toMatchObject({ ok: false, code: 'stale' });
		expect(r.published.length).toBe(before);
		expect(inLineNow(r)).toEqual(['theo', 'ana', 'bo']);
	});

	test('#4849: a turn removed while its singer was out comes back in the line once they are in', () => {
		const r = room();
		expect(r.run('add-jo2', { op: 'line.add', turnId: 'jo2', songId: 'm3' }, r.as('jo'), { now: r.now() })).toEqual({
			ok: true
		});
		step(r, 'jo', 'line.step-out');
		const t = r.act('theo', { op: 'line.remove', turnId: 'jo' });
		step(r, 'jo', 'line.step-in');
		expect(r.back('theo', t)).toEqual({ ok: true });
		expect(inLineNow(r)).toContain('jo');
	});

	test('#4849: a removed turn whose singer is still out comes back out', () => {
		const r = room();
		expect(r.run('add-jo2', { op: 'line.add', turnId: 'jo2', songId: 'm3' }, r.as('jo'), { now: r.now() })).toEqual({
			ok: true
		});
		step(r, 'jo', 'line.step-out');
		const t = r.act('theo', { op: 'line.remove', turnId: 'jo' });
		expect(r.back('theo', t)).toEqual({ ok: true });
		expect(r.state.entries.find((e) => e.id === 'jo')!.outAt).toBeTruthy();
	});

	test('#4849: a removed duet comes back solo when its partner has left the room', () => {
		const r = room();
		r.state.hydrate(
			r.state.entries.map((e) => (e.id === 'ana' ? { ...e, partnerId: 'jo', duet: { state: 'joined' as const } } : e)),
			r.state.playback
		);
		const t = r.act('theo', { op: 'line.remove', turnId: 'ana' });
		r.gate.left.add('jo');
		expect(r.back('theo', t)).toEqual({ ok: true });
		const ana = r.state.entries.find((e) => e.id === 'ana')!;
		expect(ana.partnerId ?? null).toBeNull();
		expect(ana.duet?.state).not.toBe('joined');
	});
});

test('undoIndex: after prev, else before next, else the end', () => {
	expect(undoIndex(['a', 'b', 'c'], { prevId: 'b', nextId: 'a' })).toBe(2);
	expect(undoIndex(['a', 'b', 'c'], { prevId: 'x', nextId: 'b' })).toBe(1);
	expect(undoIndex(['a', 'b', 'c'], { prevId: 'x', nextId: 'y' })).toBe(3);
	expect(undoIndex([], { prevId: null, nextId: null })).toBe(0);
});
