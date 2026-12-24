// The inbound guards for every client frame and every RoomOp (03 §1.2, D-01). API-02: unknown fields are
// ignored, wrong types are rejected with bad_request.
import { test, expect, describe } from 'bun:test';
import { parseClientFrame, parseRoomOp, type RoomOp, type UndoToken } from '$lib/contract';
import { CHEERS_PER_OP, isCheerEmoji } from '$lib/contract/ops';

const undo: UndoToken = {
	id: 'u1',
	kind: 'move',
	turnId: 't1',
	before: { prevId: null, nextId: 't2' },
	epochNowTurnId: 't0',
	expiresAt: '2026-12-03T20:10:00Z'
};

// One valid sample per op: the record's key type makes a missing op a type error.
const SAMPLES: { [K in RoomOp['op']]: Extract<RoomOp, { op: K }> } = {
	'line.add': { op: 'line.add', turnId: 't1', songId: 's1', keyShift: -2, guideLevel: null, partner: { kind: 'open' } },
	'line.move': { op: 'line.move', turnId: 't1', toIndex: 0 },
	'line.move-mine': { op: 'line.move-mine', turnId: 't1', toMineIndex: 2 },
	'line.remove': { op: 'line.remove', turnId: 't1' },
	'line.play-next': { op: 'line.play-next', turnId: 't1' },
	'line.let-others-first': { op: 'line.let-others-first', turnId: 't1' },
	'line.swap': { op: 'line.swap', turnId: 't1', songId: 's2' },
	'line.undo': { op: 'line.undo', undo },
	'turn.prefs': { op: 'turn.prefs', turnId: 't1', keyShift: 1, guideLevel: 0.5 },
	'turn.retry': { op: 'turn.retry', turnId: 't1' },
	'turn.ready': { op: 'turn.ready', turnId: 't1', ready: true },
	'turn.for-room': { op: 'turn.for-room', turnId: 't1', on: true },
	'turn.surprise': { op: 'turn.surprise', turnId: 't1', on: false },
	'line.step-out': { op: 'line.step-out' },
	'line.step-in': { op: 'line.step-in' },
	'play.pause': { op: 'play.pause' },
	'play.resume': { op: 'play.resume' },
	'play.restart': { op: 'play.restart' },
	'play.skip': { op: 'play.skip', turnId: 't1' },
	'play.end-mine': { op: 'play.end-mine', turnId: 't1' },
	'play.seek': { op: 'play.seek', turnId: 't1', toSec: 42.5 },
	'play.key': { op: 'play.key', turnId: 't1', keyShift: -4 },
	'play.guide': { op: 'play.guide', turnId: 't1', level: 1 },
	react: { op: 'react', turnId: 't1', kind: 'clap' },
	'duet.invite': { op: 'duet.invite', turnId: 't1', to: 'singer-2' },
	'duet.ask': { op: 'duet.ask', turnId: 't1' },
	'duet.open': { op: 'duet.open', turnId: 't1' },
	'duet.accept': { op: 'duet.accept', turnId: 't1' },
	'duet.decline': { op: 'duet.decline', turnId: 't1' },
	'duet.leave': { op: 'duet.leave', turnId: 't1' }
};

describe('client frames (API-02)', () => {
	test('hello, hb and resync are accepted, unknown fields dropped', () => {
		expect(parseClientFrame({ t: 'hello', epoch: 'e1', rev: 3, extra: 1 })).toEqual({
			ok: true,
			frame: { t: 'hello', epoch: 'e1', rev: 3 }
		});
		expect(parseClientFrame({ t: 'hello' })).toEqual({ ok: true, frame: { t: 'hello' } });
		expect(parseClientFrame({ t: 'hb', x: 1 })).toEqual({ ok: true, frame: { t: 'hb' } });
		expect(parseClientFrame({ t: 'hb', t0: 12.5 })).toEqual({ ok: true, frame: { t: 'hb', t0: 12.5 } });
		expect(parseClientFrame({ t: 'resync' })).toEqual({ ok: true, frame: { t: 'resync' } });
	});

	test("a replayed cmd's nightId passes through; a non-string one is bad_request (#4027)", () => {
		expect(parseClientFrame({ t: 'cmd', opId: 'o1', op: SAMPLES['line.remove'], nightId: 'n1' })).toEqual({
			ok: true,
			frame: { t: 'cmd', opId: 'o1', op: SAMPLES['line.remove'], nightId: 'n1' }
		});
		expect(parseClientFrame({ t: 'cmd', opId: 'o2', op: SAMPLES['line.remove'], nightId: 5 })).toEqual({
			ok: false,
			code: 'bad_request',
			opId: 'o2'
		});
	});

	test('a cmd with a valid op is accepted', () => {
		expect(parseClientFrame({ t: 'cmd', opId: 'o1', op: SAMPLES['line.remove'] })).toEqual({
			ok: true,
			frame: { t: 'cmd', opId: 'o1', op: SAMPLES['line.remove'] }
		});
	});

	const bad = { ok: false, code: 'bad_request' } as const;
	test.each<[string, unknown]>([
		['not an object', 'hello'],
		['null', null],
		['an array', [{ t: 'hb' }]],
		['no t', {}],
		['unknown t', { t: 'queue:sync' }],
		['hello with a numeric epoch', { t: 'hello', epoch: 7 }],
		['hello with a string rev', { t: 'hello', rev: '3' }],
		['hello with a negative rev', { t: 'hello', rev: -1 }],
		['hb with a string t0', { t: 'hb', t0: '5' }],
		['hb with a non-finite t0', { t: 'hb', t0: null }],
		['cmd with no opId', { t: 'cmd', op: SAMPLES['line.remove'] }],
		['cmd with a numeric opId', { t: 'cmd', opId: 1, op: SAMPLES['line.remove'] }]
	])('rejects %s with bad_request', (_name, frame) => {
		expect(parseClientFrame(frame)).toEqual(bad);
	});

	test("#4664: an opId or nightId past 64 is bad_request; a long opId isn't echoed, a UUID passes", () => {
		const op = SAMPLES['line.remove'];
		const uuid = '0b5e8a52-3f0e-4c58-9a57-1f4f3a8d6c21';
		expect(parseClientFrame({ t: 'cmd', opId: uuid, op })).toEqual({ ok: true, frame: { t: 'cmd', opId: uuid, op } });
		expect(parseClientFrame({ t: 'cmd', opId: 'o'.repeat(64), op }).ok).toBe(true);
		expect(parseClientFrame({ t: 'cmd', opId: 'o'.repeat(65), op })).toEqual(bad);
		expect(parseClientFrame({ t: 'cmd', opId: 'o1', op, nightId: 'n'.repeat(65) })).toEqual({ ...bad, opId: 'o1' });
	});

	test('a cmd with a bad op is bad_request and keeps its opId for the reject', () => {
		expect(parseClientFrame({ t: 'cmd', opId: 'o9', op: { op: 'line.remove', turnId: 5 } })).toEqual({
			...bad,
			opId: 'o9'
		});
		expect(parseClientFrame({ t: 'cmd', opId: 'o9', op: { op: 'line.move' } })).toEqual({ ...bad, opId: 'o9' });
	});
});

describe('room ops (API-02)', () => {
	for (const sample of Object.values(SAMPLES)) {
		test(`${sample.op}: accepted, unknown fields dropped`, () => {
			expect(parseRoomOp({ ...sample, junk: true })).toEqual(sample);
		});

		const fields = Object.keys(sample).filter((k) => k !== 'op');
		test(`${sample.op}: a wrong-typed field is rejected`, () => {
			expect(parseRoomOp({ ...sample, op: 7 })).toBeNull();
			for (const f of fields) expect(parseRoomOp({ ...sample, [f]: { wrong: true } })).toBeNull();
		});
	}

	test('a missing required field is rejected; optional fields may be absent', () => {
		expect(parseRoomOp({ op: 'line.move', turnId: 't1' })).toBeNull();
		expect(parseRoomOp({ op: 'line.add', turnId: 't1', songId: 's1' })).toEqual({
			op: 'line.add',
			turnId: 't1',
			songId: 's1'
		});
	});

	test('value-type edges: fractional index, negative seek, unknown reaction, bad duet ask, bad undo kind', () => {
		expect(parseRoomOp({ op: 'line.move', turnId: 't1', toIndex: 1.5 })).toBeNull();
		expect(parseRoomOp({ op: 'play.seek', turnId: 't1', toSec: -1 })).toBeNull();
		expect(parseRoomOp({ op: 'react', turnId: 't1', kind: 'laugh' })).toBeNull();
		expect(parseRoomOp({ ...SAMPLES['line.add'], partner: { kind: 'invite' } })).toBeNull();
		expect(parseRoomOp({ op: 'line.undo', undo: { ...undo, kind: 'nope' } })).toBeNull();
		expect(parseRoomOp({ op: 'line.undo', undo: { ...undo, before: { prevId: 3, nextId: null } } })).toBeNull();
	});

	test('NEW-08: a react carries 1 to CHEERS_PER_OP (8) cheers, whole; no n is one tap', () => {
		const react = { op: 'react', turnId: 't1', kind: 'clap' } as const;
		expect(CHEERS_PER_OP).toBe(8);
		expect(parseRoomOp(react)).toEqual(react);
		for (const n of [1, 8]) expect(parseRoomOp({ ...react, n })).toEqual({ ...react, n });
		for (const n of [0, 9, -1, 1.5, 1e9, Infinity, NaN, '8', null]) expect(parseRoomOp({ ...react, n })).toBeNull();
	});

	test('#5933 (ENC-NGBE-008): an emoji cheer carries one RGI emoji; a built-in carries none', () => {
		const emoji = { op: 'react', turnId: 't1', kind: 'emoji' } as const;
		for (const e of ['🎉', '👍🏽', '👨‍👩‍👧', '🇯🇵', '1️⃣', '❤️'])
			expect(parseRoomOp({ ...emoji, emoji: e })).toEqual({ ...emoji, emoji: e });
		expect(parseRoomOp({ ...emoji, emoji: '🎉', n: 3 })).toEqual({ ...emoji, emoji: '🎉', n: 3 });
		// No emoji, or a built-in that carries one, is no cheer at all.
		expect(parseRoomOp(emoji)).toBeNull();
		expect(parseRoomOp({ op: 'react', turnId: 't1', kind: 'clap', emoji: '🎉' })).toBeNull();
		for (const e of ['a', '🎉🎉', ':)', '', ' 🎉', '🎉'.repeat(21), 7, null])
			expect(parseRoomOp({ ...emoji, emoji: e })).toBeNull();
		expect(isCheerEmoji('🎉')).toBe(true);
	});

	test("#4664: every id an op carries is at most 64; an Undo token is the signer's length", () => {
		const long = 'x'.repeat(65);
		for (const sample of Object.values(SAMPLES)) {
			if ('turnId' in sample) expect(parseRoomOp({ ...sample, turnId: long })).toBeNull();
			if ('songId' in sample) expect(parseRoomOp({ ...sample, songId: long })).toBeNull();
			if ('to' in sample) expect(parseRoomOp({ ...sample, to: long })).toBeNull();
		}
		expect(parseRoomOp({ ...SAMPLES['line.add'], partner: { kind: 'invite', to: long } })).toBeNull();
		for (const k of ['turnId', 'epochNowTurnId', 'prevSongId', 'expiresAt'] as const)
			expect(parseRoomOp({ op: 'line.undo', undo: { ...undo, [k]: long } })).toBeNull();
		expect(parseRoomOp({ op: 'line.undo', undo: { ...undo, before: { prevId: long, nextId: null } } })).toBeNull();
		expect(parseRoomOp({ op: 'line.undo', undo: { ...undo, before: { prevId: null, nextId: long } } })).toBeNull();
		// A signed token runs to a few hundred characters; past the signer's 4096 it is not one.
		expect(parseRoomOp({ op: 'line.undo', undo: { ...undo, id: 'u'.repeat(400) } })).toEqual({
			op: 'line.undo',
			undo: { ...undo, id: 'u'.repeat(400) }
		});
		expect(parseRoomOp({ op: 'line.undo', undo: { ...undo, id: 'u'.repeat(4097) } })).toBeNull();
	});

	test('nested objects drop unknown fields too', () => {
		const op = parseRoomOp({ op: 'line.undo', undo: { ...undo, extra: 1, before: { ...undo.before, x: 2 } } });
		expect(op).toEqual({ op: 'line.undo', undo });
		const add = parseRoomOp({ ...SAMPLES['line.add'], partner: { kind: 'invite', to: 'p2', why: 'x' } });
		expect(add).toEqual({ ...SAMPLES['line.add'], partner: { kind: 'invite', to: 'p2' } });
	});

	test('an op name inherited from Object.prototype is not an op', () => {
		expect(parseRoomOp({ op: 'toString' })).toBeNull();
		expect(parseRoomOp({ op: '__proto__' })).toBeNull();
	});
});
