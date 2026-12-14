// #5428 (slice 1a): the playback ops' rules as pure functions of the room as read. No engine, no state, no clock: each
// case is a plain room and an op. The engine's own runs are playback-cmd.test's.
import { describe, expect, test } from 'bun:test';
import { decide, settle, type PlayAfter, type PlayRoom } from '$lib/server/realtime/decide';
import type { PlaybackOp } from '$lib/contract/ops';
import type { QueueEntry } from '$lib/contract';

const turn = (singerId: string, partnerId?: string): QueueEntry => ({
	id: 't1',
	mediaId: 'm1',
	singerId,
	status: 'playing',
	rotationSeq: 1,
	addedAt: 1,
	keyShift: 0,
	...(partnerId ? { partnerId, duet: { state: 'joined' } } : {})
});

/** Maya's song plays; anything else is set per case. */
const room = (o: Partial<PlayRoom> = {}): PlayRoom => ({
	stage: 't1',
	turn: turn('maya'),
	isPlaying: true,
	held: false,
	inIntro: false,
	awaitsStart: false,
	partyStarted: true,
	playbackLocked: false,
	...o
});

const skip: PlaybackOp = { op: 'play.skip', turnId: 't1' };

describe('decide', () => {
	test('before the party starts, every op waits as `starting`', () => {
		expect(decide(room({ partyStarted: false }), { op: 'play.pause' }, 'maya')).toEqual({
			ok: false,
			code: 'starting',
			detail: { reason: 'not-started' }
		});
	});

	test('an op naming a turn no longer on stage is stale', () => {
		expect(decide(room(), { op: 'play.skip', turnId: 't0' }, 'theo')).toEqual({ ok: false, code: 'stale' });
	});

	test("End song is the singer's alone: a joined partner and the room are refused", () => {
		const duet = room({ turn: turn('maya', 'jo') });
		const end: PlaybackOp = { op: 'play.end-mine', turnId: 't1' };
		expect(decide(duet, end, 'jo')).toEqual({ ok: false, code: 'not_yours' });
		expect(decide(duet, end, 'theo')).toEqual({ ok: false, code: 'not_yours' });
		expect(decide(duet, end, 'maya').ok).toBe(true);
	});

	test('a second Resume of a playing song, or Pause of a paused one, is stale', () => {
		expect(decide(room(), { op: 'play.resume' }, 'theo')).toEqual({ ok: false, code: 'stale' });
		expect(decide(room({ isPlaying: false }), { op: 'play.pause' }, 'theo')).toEqual({ ok: false, code: 'stale' });
	});

	test('a Pause in the intro or a failure hold still does something', () => {
		expect(decide(room({ isPlaying: false, inIntro: true }), { op: 'play.pause' }, 'theo').ok).toBe(true);
		expect(decide(room({ isPlaying: false, held: true }), { op: 'play.pause' }, 'theo').ok).toBe(true);
	});

	test('a locked sender is not told stale: the engine answers `locked`', () => {
		const d = decide(room({ playbackLocked: true }), { op: 'play.resume' }, 'theo');
		expect(d).toEqual({ ok: true, effects: [{ kind: 'player', cmd: { cmd: 'play' }, asOwner: false }], start: false });
	});

	test("a joined partner sends Start, the guide and the key as the turn's own (DL-BLD-188), the transport as the room", () => {
		const duet = { turn: turn('maya', 'jo'), awaitsStart: true, inIntro: true, isPlaying: false };
		const owner = (op: PlaybackOp) => {
			const d = decide(room(duet), op, 'jo');
			return d.ok && d.effects[0].asOwner;
		};
		expect(owner({ op: 'play.resume' })).toBe(true);
		expect(owner({ op: 'play.guide', turnId: 't1', level: 2 })).toBe(true);
		expect(owner({ op: 'play.key', turnId: 't1', keyShift: 1 })).toBe(true);
		expect(owner({ op: 'play.restart' })).toBe(false);
	});

	test('a Resume in the intro is Start; each op names its engine command', () => {
		const d = decide(room({ inIntro: true, isPlaying: false }), { op: 'play.resume' }, 'maya');
		expect(d).toEqual({ ok: true, effects: [{ kind: 'player', cmd: { cmd: 'play' }, asOwner: true }], start: true });
		const cmd = (op: PlaybackOp) => {
			const r = decide(room(), op, 'maya');
			return r.ok && r.effects[0].cmd;
		};
		expect(cmd({ op: 'play.restart' })).toEqual({ cmd: 'restart', entryId: 't1' });
		expect(cmd({ op: 'play.end-mine', turnId: 't1' })).toEqual({ cmd: 'skip', entryId: 't1' });
		expect(cmd({ op: 'play.seek', turnId: 't1', toSec: 30 })).toEqual({ cmd: 'seek', entryId: 't1', positionSec: 30 });
		expect(cmd({ op: 'play.key', turnId: 't1', keyShift: -2 })).toEqual({ cmd: 'key', entryId: 't1', semitones: -2 });
	});
});

describe('settle', () => {
	const after = (o: Partial<PlayAfter> = {}): PlayAfter => ({
		stage: 't2',
		backInIntro: false,
		successor: { ...turn('ana'), id: 't2' },
		...o
	});

	test("a skip of someone else's song is noticed and earns its Undo", () => {
		const s = settle(room(), skip, 'theo', false, after());
		expect(s).toEqual({ ok: true, notice: { key: 'notice.skip', turnId: 't1' }, undoFor: turn('maya') });
	});

	test('no Undo for your own song, or when your own turn started next', () => {
		expect(settle(room(), skip, 'maya', false, after())).toEqual({
			ok: true,
			notice: { key: 'notice.skip', turnId: 't1' }
		});
		const yoursNext = after({ successor: { ...turn('theo'), id: 't2' } });
		expect(settle(room(), skip, 'theo', false, yoursNext)).not.toHaveProperty('undoFor');
	});

	test('a Play on an idle stage that started nothing is stale', () => {
		const idle = room({ stage: null, turn: undefined, isPlaying: false });
		expect(settle(idle, { op: 'play.resume' }, 'theo', false, after({ stage: null }))).toEqual({
			ok: false,
			code: 'stale'
		});
	});

	test('Start, or a resume or restart left in the intro, tells the room nothing', () => {
		expect(settle(room(), { op: 'play.resume' }, 'maya', true, after())).toEqual({ ok: true });
		expect(settle(room(), { op: 'play.restart' }, 'theo', false, after({ backInIntro: true }))).toEqual({ ok: true });
		expect(settle(room(), { op: 'play.seek', turnId: 't1', toSec: 3 }, 'theo', false, after())).toEqual({ ok: true });
	});
});
