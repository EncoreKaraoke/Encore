// ENC-API-025 (D-05, D-38): the playback ops under canRoom(), their notices, and the skip's Undo (R3-01).
import { describe, expect, test } from 'bun:test';
import type { HubDeps } from '$lib/server/realtime/hub';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { createPlayback, SKIP_UNDO_MS } from '$lib/server/realtime/playback-cmd';
import { createSigner } from '$lib/server/signed-token';
import { AuthoritativeState } from '$lib/server/state/store';
import type { RoomGate } from '$lib/server/rooms/room-gate';
import type { RoomControl } from '$lib/contract/roles';
import { parseRoomOp, type PlaybackOp } from '$lib/contract/ops';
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
	guideMixRef: `derived/stems/${id}-guide.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

let seq = 0;
const entry = (id: string): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId: id,
	status: 'queued',
	rotationSeq: seq,
	addedAt: ++seq,
	keyShift: id === 'theo' ? 2 : 0
});

const lockedBy = (locks: RoomControl[]) =>
	({
		ok: false,
		code: 'locked',
		host: { by: { singerId: 'alex' }, since: '2026-12-05T22:00:00.000Z', locks, all: false }
	}) as RoomGate;

/** Maya sings (with Jo joined, for `duet`); Theo, Ana and Jo wait. */
function room(duet = false) {
	const state = new AuthoritativeState();
	const maya = duet ? ({ ...entry('maya'), partnerId: 'jo', duet: { state: 'joined' } } as QueueEntry) : entry('maya');
	state.hydrate([maya, entry('theo'), entry('ana'), entry('jo')], null);
	const gate = { locks: [] as RoomControl[], notJoined: false, whoCanSkip: 'everyone' as 'everyone' | 'singer' };
	const base: Omit<HubDeps, 'actorSingerId'> = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media('m1')]]),
		roomGate: (control) =>
			gate.notJoined
				? ({ ok: false, code: 'not_joined' } as RoomGate)
				: gate.locks.includes(control)
					? lockedBy(gate.locks)
					: { ok: true },
		getSettings: () => ({ room: { whoCanSkip: gate.whoCanSkip } }) as ReturnType<NonNullable<HubDeps['getSettings']>>
	};
	const as = (actorSingerId: string | undefined): HubDeps => ({ ...base, actorSingerId });
	handlePlayerCommand({ cmd: 'play' }, as('maya'));
	let now = 1_000_000;
	const playback = createPlayback(
		createSigner(undefined, () => now),
		() => now
	);
	const run = (who: string | undefined, op: PlaybackOp) => playback.run(op, as(who));
	const stage = () => state.playback.currentEntryId;
	const line = () =>
		state.entries
			.filter(isWaiting)
			.sort((a, b) => a.rotationSeq - b.rotationSeq)
			.map((e) => e.id);
	return { state, gate, as, run, playback, stage, line, tick: (ms: number) => (now += ms) };
}

describe('acceptance (#1916)', () => {
	test('a late skip with an old turnId returns stale and skips nothing', () => {
		const r = room();
		expect(r.run('ana', { op: 'play.skip', turnId: 'maya' })).toMatchObject({ ok: true });
		expect(r.stage()).toBe('theo');
		// Ana's second tap still names Maya's song: Theo's is not taken with it.
		expect(r.run('ana', { op: 'play.skip', turnId: 'maya' })).toEqual({ ok: false, code: 'stale' });
		expect(r.stage()).toBe('theo');
		expect(r.line()).toEqual(['ana', 'jo']);
	});

	test('a skip of someone else’s song is undoable until the next song starts', () => {
		const r = room();
		const skipped = r.run('ana', { op: 'play.skip', turnId: 'maya' });
		if (!skipped.ok || !skipped.undo) throw new Error('no undo');
		expect(skipped.undo).toMatchObject({ kind: 'skip', turnId: 'maya', before: { nextId: 'theo' } });
		expect(r.stage()).toBe('theo');
		expect(r.playback.undo(skipped.undo, 'u1', r.as('ana'))).toEqual({ ok: true });
		// Maya is back on stage, and Theo back at the front of the line with his key.
		expect(r.stage()).toBe('maya');
		expect(r.line()).toEqual(['theo', 'ana', 'jo']);
		expect(r.state.entries.find((e) => e.id === 'theo')?.keyShift).toBe(2);
		// Spent: the same token does nothing twice.
		expect(r.playback.undo(skipped.undo, 'u2', r.as('ana'))).toEqual({ ok: false, code: 'undo_expired' });
	});

	test('#4638: the Undo picks the song up where it was skipped, not from the top', () => {
		const r = room();
		expect(r.run('ana', { op: 'play.seek', turnId: 'maya', toSec: 60 })).toMatchObject({ ok: true });
		// The TV's report anchors the playhead, which runs on: 5 s later the song is at 65 s.
		r.state.setPosition(60, 1_000_000);
		r.tick(5_000);
		const skipped = r.run('ana', { op: 'play.skip', turnId: 'maya' });
		if (!skipped.ok || !skipped.undo) throw new Error('no undo');
		expect(r.playback.undo(skipped.undo, 'u1', r.as('ana'))).toEqual({ ok: true });
		expect(r.stage()).toBe('maya');
		expect(r.state.playback).toMatchObject({ positionSec: 65, isPlaying: true });
	});

	test('#4664: a seek past the end lands on the end; a song of no known length takes the position as sent', () => {
		const r = room();
		expect(r.run('ana', { op: 'play.seek', turnId: 'maya', toSec: 1e12 })).toMatchObject({ ok: true });
		expect(r.state.playback.positionSec).toBe(100);
		expect(r.run('ana', { op: 'play.seek', turnId: 'maya', toSec: 40 })).toMatchObject({ ok: true });
		expect(r.state.playback.positionSec).toBe(40);
		const unknown = room();
		const deps = { ...unknown.as('ana'), mediaById: new Map([['m1', { ...media('m1'), durationSec: 0 }]]) };
		expect(handlePlayerCommand({ cmd: 'seek', entryId: 'maya', positionSec: 250 }, deps)).toBeNull();
		expect(unknown.state.playback.positionSec).toBe(250);
	});

	test('#4664: a real skip Undo token passes the op guard', () => {
		const skipped = room().run('ana', { op: 'play.skip', turnId: 'maya' });
		if (!skipped.ok || !skipped.undo) throw new Error('no undo');
		expect(skipped.undo.id.length).toBeGreaterThan(64);
		expect(parseRoomOp({ op: 'line.undo', undo: skipped.undo })).toEqual({ op: 'line.undo', undo: skipped.undo });
	});

	test('#4639: a skip that starts the skipper’s own turn gets no Undo', () => {
		const r = room();
		// Theo is next, so his skip of Maya's song starts his own.
		const skipped = r.run('theo', { op: 'play.skip', turnId: 'maya' });
		expect(skipped).toMatchObject({ ok: true });
		expect(r.stage()).toBe('theo');
		expect('undo' in skipped && skipped.undo).toBeFalsy();
	});

	test('#4639: nor when the turn it starts is a duet the skipper joined', () => {
		const r = room();
		const theo = r.state.entries.find((e) => e.id === 'theo')!;
		r.state.hydrate(
			[
				r.state.entries.find((e) => e.id === 'maya')!,
				{ ...theo, partnerId: 'ana', duet: { state: 'joined' } } as QueueEntry,
				...r.state.entries.filter((e) => e.id !== 'maya' && e.id !== 'theo')
			],
			r.state.playback
		);
		const skipped = r.run('ana', { op: 'play.skip', turnId: 'maya' });
		expect(r.stage()).toBe('theo');
		expect('undo' in skipped && skipped.undo).toBeFalsy();
	});

	test('once the song after the skipped one has moved on, the Undo is too late', () => {
		const r = room();
		const skipped = r.run('ana', { op: 'play.skip', turnId: 'maya' });
		if (!skipped.ok || !skipped.undo) throw new Error('no undo');
		expect(r.run('theo', { op: 'play.end-mine', turnId: 'theo' })).toMatchObject({ ok: true });
		expect(r.stage()).toBe('ana');
		expect(r.playback.undo(skipped.undo, 'u1', r.as('ana'))).toEqual({ ok: false, code: 'undo_expired' });
		expect(r.stage()).toBe('ana');
	});

	test('while the night is ending (D-23), a skip’s Undo is undo_expired and puts nothing back on stage', () => {
		const r = room();
		const skipped = r.run('ana', { op: 'play.skip', turnId: 'maya' });
		if (!skipped.ok || !skipped.undo) throw new Error('no undo');
		const ending: HubDeps = { ...r.as('ana'), stageHeld: () => true };
		expect(r.playback.undo(skipped.undo, 'u1', ending)).toEqual({ ok: false, code: 'undo_expired' });
		expect(r.stage()).toBe('theo');
	});

	test("#3956: a skip's Undo the room gate refuses for not being joined answers not_joined, read off its code", () => {
		const r = room();
		const skipped = r.run('ana', { op: 'play.skip', turnId: 'maya' });
		if (!skipped.ok || !skipped.undo) throw new Error('no undo');
		r.gate.notJoined = true;
		expect(r.playback.undo(skipped.undo, 'u1', r.as('jo'))).toEqual({ ok: false, code: 'not_joined' });
	});

	test('the Undo dies with its window, and only its maker or a skipper may use it', () => {
		const r = room();
		const skipped = r.run('ana', { op: 'play.skip', turnId: 'maya' });
		if (!skipped.ok || !skipped.undo) throw new Error('no undo');
		r.gate.locks = ['skip'];
		expect(r.playback.undo(skipped.undo, 'u1', r.as('jo'))).toEqual({ ok: false, code: 'locked' });
		r.tick(SKIP_UNDO_MS + 1);
		expect(r.playback.undo(skipped.undo, 'u2', r.as('ana'))).toEqual({ ok: false, code: 'undo_expired' });
	});
});

describe('who may send each op (D-05)', () => {
	test('pause, resume, restart and seek on someone else’s song are the playback control', () => {
		const r = room();
		r.gate.locks = ['playback'];
		for (const op of [
			{ op: 'play.pause' },
			{ op: 'play.resume' },
			{ op: 'play.restart' },
			{ op: 'play.seek', turnId: 'maya', toSec: 30 }
		] as PlaybackOp[])
			expect(r.run('ana', op), op.op).toEqual({ ok: false, code: 'locked' });
		// Your own song is always yours.
		expect(r.run('maya', { op: 'play.pause' })).toEqual({
			ok: true,
			notice: { key: 'notice.pause', turnId: 'maya' }
		});
		expect(r.state.playback.isPlaying).toBe(false);
		expect(r.run('maya', { op: 'play.resume' })).toEqual({ ok: true, notice: { key: 'notice.play', turnId: 'maya' } });
		expect(r.run('maya', { op: 'play.restart' })).toEqual({
			ok: true,
			notice: { key: 'notice.restart', turnId: 'maya' }
		});
		expect(r.run('maya', { op: 'play.seek', turnId: 'maya', toSec: 30 })).toEqual({ ok: true });
		expect(r.state.playback.positionSec).toBe(30);
	});

	test("D-05: restart names no song; the old phone's turnId no longer reaches the op (CLN-001)", () => {
		expect(parseRoomOp({ op: 'play.restart', turnId: 'gone' })).toEqual({ op: 'play.restart' });
		const r = room();
		expect(r.run('maya', { op: 'play.restart' })).toEqual({
			ok: true,
			notice: { key: 'notice.restart', turnId: 'maya' }
		});
	});

	test('skip is the skip control and whoCanSkip; your own skip has no Undo', () => {
		const r = room();
		r.gate.whoCanSkip = 'singer';
		expect(r.run('ana', { op: 'play.skip', turnId: 'maya' })).toEqual({ ok: false, code: 'not_yours' });
		r.gate.whoCanSkip = 'everyone';
		r.gate.locks = ['skip'];
		expect(r.run('ana', { op: 'play.skip', turnId: 'maya' })).toEqual({ ok: false, code: 'locked' });
		expect(r.stage()).toBe('maya');
		expect(r.run('maya', { op: 'play.skip', turnId: 'maya' })).toEqual({
			ok: true,
			notice: { key: 'notice.skip', turnId: 'maya' }
		});
		expect(r.stage()).toBe('theo');
	});

	test('End song is the singer’s own, never an old turn; key and guide are the sound control (#5674)', () => {
		const r = room();
		expect(r.run('ana', { op: 'play.end-mine', turnId: 'maya' })).toEqual({ ok: false, code: 'not_yours' });
		// Open to everyone by default.
		expect(r.run('ana', { op: 'play.key', turnId: 'maya', keyShift: -1 })).toEqual({ ok: true });
		expect(r.run('ana', { op: 'play.guide', turnId: 'maya', level: 0.5 })).toEqual({ ok: true });
		expect(r.state.playback.keyShift).toBe(-1);
		// The host's `sound` lock: the singer's alone (and the host's, whom the gate lets in).
		r.gate.locks = ['sound'];
		expect(r.run('ana', { op: 'play.key', turnId: 'maya', keyShift: 1 })).toEqual({ ok: false, code: 'locked' });
		expect(r.run('ana', { op: 'play.guide', turnId: 'maya', level: 0 })).toEqual({ ok: false, code: 'locked' });
		expect(r.state.playback.keyShift).toBe(-1);
		// `playback` and `sound` are separate locks.
		r.gate.locks = ['playback'];
		expect(r.run('ana', { op: 'play.key', turnId: 'maya', keyShift: 1 })).toEqual({ ok: true });
		r.gate.locks = ['sound'];
		expect(r.run('maya', { op: 'play.key', turnId: 'theo', keyShift: 2 })).toEqual({ ok: false, code: 'stale' });
		expect(r.run('maya', { op: 'play.key', turnId: 'maya', keyShift: 2 })).toEqual({ ok: true });
		expect(r.state.playback.keyShift).toBe(2);
		expect(r.run('maya', { op: 'play.end-mine', turnId: 'maya' })).toEqual({ ok: true });
		expect(r.stage()).toBe('theo');
	});

	test('DL-BLD-188: a joined duet partner sets the live key and guide, never locked; End song stays the singer’s', () => {
		const r = room(true);
		r.gate.locks = ['sound'];
		expect(r.run('jo', { op: 'play.end-mine', turnId: 'maya' })).toEqual({ ok: false, code: 'not_yours' });
		expect(r.run('jo', { op: 'play.key', turnId: 'maya', keyShift: 3 })).toEqual({ ok: true });
		expect(r.state.playback.keyShift).toBe(3);
		expect(r.stage()).toBe('maya');
		expect(r.run('jo', { op: 'play.guide', turnId: 'maya', level: 0.5 })).toEqual({ ok: true });
		expect(r.run('maya', { op: 'play.end-mine', turnId: 'maya' })).toEqual({ ok: true });
	});

	test('#5674: a joined duet partner’s key counts as the turn’s own: the night remembers it, not a guest’s', () => {
		const r = room(true);
		const ended: { keyShift: number }[] = [];
		const capture = (who: string): HubDeps => ({ ...r.as(who), onTurnEnded: (_e, _end, w) => ended.push(w) });
		expect(r.playback.run({ op: 'play.key', turnId: 'maya', keyShift: 3 }, capture('jo'))).toEqual({ ok: true });
		expect(r.playback.run({ op: 'play.key', turnId: 'maya', keyShift: -2 }, capture('theo'))).toEqual({ ok: true });
		expect(r.state.playback.keyShift).toBe(-2);
		expect(r.playback.run({ op: 'play.end-mine', turnId: 'maya' }, capture('maya'))).toEqual({ ok: true });
		expect(ended).toEqual([expect.objectContaining({ keyShift: 3 })]);
	});

	test('#5674: a joined partner’s key and guide name nobody; a guest’s names that guest', () => {
		const r = room(true);
		expect(r.run('jo', { op: 'play.key', turnId: 'maya', keyShift: 3 })).toEqual({ ok: true });
		expect(r.run('jo', { op: 'play.guide', turnId: 'maya', level: 0.5 })).toEqual({ ok: true });
		expect(r.state.playback).toMatchObject({ keyBy: null, guideBy: null });
		expect(r.run('theo', { op: 'play.key', turnId: 'maya', keyShift: -2 })).toEqual({ ok: true });
		expect(r.run('ana', { op: 'play.guide', turnId: 'maya', level: 0.9 })).toEqual({ ok: true });
		expect(r.state.playback).toMatchObject({ keyBy: 'theo', guideBy: 'ana' });
		// The partner's own change takes it back for the turn.
		expect(r.run('jo', { op: 'play.key', turnId: 'maya', keyShift: 1 })).toEqual({ ok: true });
		expect(r.state.playback.keyBy).toBeNull();
	});

	test('#5337: the transport is the room’s for a joined partner: the locks and "Who can skip: The singer" hold', () => {
		const r = room(true);
		r.gate.whoCanSkip = 'singer';
		expect(r.run('jo', { op: 'play.skip', turnId: 'maya' })).toEqual({ ok: false, code: 'not_yours' });
		r.gate.locks = ['playback'];
		expect(r.run('jo', { op: 'play.pause' })).toEqual({ ok: false, code: 'locked' });
		expect(r.state.playback.isPlaying).toBe(true);
	});

	test("#4530: a joined partner's pause names the partner", () => {
		const r = room(true);
		expect(r.run('jo', { op: 'play.pause' })).toMatchObject({ ok: true });
		expect(r.state.playback.pausedBy).toBe('jo');
		r.run('maya', { op: 'play.resume' });
		r.run('maya', { op: 'play.pause' });
		expect(r.state.playback.pausedBy).toBe('maya');
	});

	test('a socket that never joined sends none', () => {
		const r = room();
		expect(r.run(undefined, { op: 'play.pause' })).toEqual({ ok: false, code: 'not_joined' });
		expect(r.state.playback.isPlaying).toBe(true);
	});
});
