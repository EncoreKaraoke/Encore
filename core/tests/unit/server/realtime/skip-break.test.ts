// #5676 (03 D-05 Skip a break): `fromGap` on `play.seek` (intro, solo) and `play.skip` (outro), checked against the
// song on stage's lyric gaps; the lines read once when the song reaches the stage.
import { describe, expect, test } from 'bun:test';
import type { HubDeps } from '$lib/server/realtime/hub';
import { decide, type Breaks, type PlayRoom } from '$lib/server/realtime/decide';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { createPlayback, type StageBreaks } from '$lib/server/realtime/playback-cmd';
import { StageLyrics, stageSpans } from '$lib/server/realtime/stage-lyrics';
import { createSigner } from '$lib/server/signed-token';
import { AuthoritativeState } from '$lib/server/state/store';
import type { RoomGate } from '$lib/server/rooms/room-gate';
import type { RoomControl } from '$lib/contract/roles';
import { parseRoomOp, type PlaybackOp } from '$lib/contract/ops';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';

/** A 30 s intro, a 14 s solo, a 9 s break and a 20 s outro to the song's 120 s end. */
const lines = [
	{ start: 30, end: 40 },
	{ start: 44, end: 50 },
	{ start: 64, end: 70 },
	{ start: 79, end: 100 }
];

describe('decide', () => {
	const turn: QueueEntry = {
		id: 't1',
		mediaId: 'm1',
		singerId: 'maya',
		status: 'playing',
		rotationSeq: 1,
		addedAt: 1,
		keyShift: 0
	};
	const breaks = (positionSec: number, o: Partial<Breaks> = {}): Breaks => ({
		lines,
		durationSec: 120,
		onsetsMs: [],
		positionSec,
		...o
	});
	const room = (b: Breaks | null): PlayRoom => ({
		stage: 't1',
		turn,
		isPlaying: true,
		held: false,
		inIntro: false,
		awaitsStart: false,
		partyStarted: true,
		playbackLocked: false,
		breaks: b
	});
	const seek = (fromGap: number, toSec = 0): PlaybackOp => ({ op: 'play.seek', turnId: 't1', toSec, fromGap });
	const cmdOf = (d: ReturnType<typeof decide>) => (d.ok ? d.effects[0].cmd : d);

	// `gap`: the engine holds it to the Skip lock, not the Pause lock.
	test('a skip of the intro or a solo lands 4 s before the next line, whatever toSec the phone sent', () => {
		expect(cmdOf(decide(room(breaks(10)), seek(0, 99), 'theo'))).toEqual({
			cmd: 'seek',
			entryId: 't1',
			positionSec: 26,
			gap: true
		});
		expect(cmdOf(decide(room(breaks(52)), seek(2), 'theo'))).toEqual({
			cmd: 'seek',
			entryId: 't1',
			positionSec: 60,
			gap: true
		});
	});

	test('the landing snaps back to a beat onset within 1 s', () => {
		const d = decide(room(breaks(52, { onsetsMs: [59_250, 61_000] })), seek(2), 'theo');
		expect(cmdOf(d)).toEqual({ cmd: 'seek', entryId: 't1', positionSec: 59.25, gap: true });
	});

	test('a late tap is stale: the gap is over, or 5 s or less of it is left', () => {
		expect(decide(room(breaks(65)), seek(2), 'theo')).toEqual({ ok: false, code: 'stale' });
		expect(decide(room(breaks(59)), seek(2), 'theo')).toEqual({ ok: false, code: 'stale' });
		expect(decide(room(breaks(45)), seek(2), 'theo')).toEqual({ ok: false, code: 'stale' });
		expect(decide(room(breaks(58.9)), seek(2), 'theo').ok).toBe(true);
	});

	test('a gap under 12 s, or no gap at that line, is stale', () => {
		expect(decide(room(breaks(71)), seek(3), 'theo')).toEqual({ ok: false, code: 'stale' });
		expect(decide(room(breaks(41)), seek(1), 'theo')).toEqual({ ok: false, code: 'stale' });
		expect(decide(room(breaks(41)), seek(9), 'theo')).toEqual({ ok: false, code: 'stale' });
	});

	test('lyrics not read yet, or none: stale, never a jump', () => {
		expect(decide(room(null), seek(0), 'theo')).toEqual({ ok: false, code: 'stale' });
	});

	test('the outro is a skip that ends the song; a seek past the last line or a skip of a solo is a bad request', () => {
		const outro: PlaybackOp = { op: 'play.skip', turnId: 't1', fromGap: 4 };
		expect(cmdOf(decide(room(breaks(101)), outro, 'theo'))).toEqual({ cmd: 'skip', entryId: 't1', sung: true });
		expect(decide(room(breaks(116)), outro, 'theo')).toEqual({ ok: false, code: 'stale' });
		expect(decide(room(breaks(101)), seek(4), 'theo')).toEqual({ ok: false, code: 'bad_request' });
		expect(decide(room(breaks(52)), { op: 'play.skip', turnId: 't1', fromGap: 2 }, 'theo')).toEqual({
			ok: false,
			code: 'bad_request'
		});
	});

	test('without fromGap, a seek and a skip are as they were: the breaks are not read', () => {
		const plain = decide(room(null), { op: 'play.seek', turnId: 't1', toSec: 12 }, 'theo');
		expect(cmdOf(plain)).toEqual({ cmd: 'seek', entryId: 't1', positionSec: 12 });
		expect(cmdOf(decide(room(null), { op: 'play.skip', turnId: 't1' }, 'theo'))).toEqual({
			cmd: 'skip',
			entryId: 't1'
		});
	});

	test('an intro or solo Undo goes back to toSec in the same gap, while its next line hasn’t started', () => {
		const undo = (toSec: number): PlaybackOp => ({ op: 'play.seek', turnId: 't1', toSec, fromGap: 2, undo: true });
		expect(cmdOf(decide(room(breaks(60)), undo(52), 'theo'))).toEqual({
			cmd: 'seek',
			entryId: 't1',
			positionSec: 52,
			gap: true
		});
		// The next line has started, or the playhead is out of the gap: nothing to take back.
		expect(decide(room(breaks(64)), undo(52), 'theo')).toEqual({ ok: false, code: 'stale' });
		expect(decide(room(breaks(41)), undo(52), 'theo')).toEqual({ ok: false, code: 'stale' });
		expect(decide(room(null), undo(52), 'theo')).toEqual({ ok: false, code: 'stale' });
		// Never out of the gap it names.
		expect(decide(room(breaks(60)), undo(30), 'theo')).toEqual({ ok: false, code: 'bad_request' });
		expect(decide(room(breaks(60)), undo(64), 'theo')).toEqual({ ok: false, code: 'bad_request' });
	});

	test('a joined partner sends an intro or solo skip and its Undo as the turn’s own; the outro and a plain seek not', () => {
		const duet: PlayRoom = { ...room(null), turn: { ...turn, partnerId: 'jo', duet: { state: 'joined' } } };
		const asOwner = (b: Breaks, op: PlaybackOp, who = 'jo') => {
			const d = decide({ ...duet, breaks: b }, op, who);
			return d.ok ? d.effects[0].asOwner : d;
		};
		expect(asOwner(breaks(10), seek(0))).toBe(true);
		expect(asOwner(breaks(52), seek(2))).toBe(true);
		expect(asOwner(breaks(60), { op: 'play.seek', turnId: 't1', toSec: 52, fromGap: 2, undo: true })).toBe(true);
		// The outro ends the song, which is the singer's (DL-OWN-11); a plain seek is the transport.
		expect(asOwner(breaks(101), { op: 'play.skip', turnId: 't1', fromGap: 4 })).toBe(false);
		expect(asOwner(breaks(52), { op: 'play.seek', turnId: 't1', toSec: 12 })).toBe(false);
		// Anyone else's solo skip is the room's.
		expect(asOwner(breaks(52), seek(2), 'theo')).toBe(false);
	});

	test('an old turnId is stale before the gap is read', () => {
		expect(decide(room(breaks(10)), { op: 'play.seek', turnId: 't0', toSec: 0, fromGap: 0 }, 'theo')).toEqual({
			ok: false,
			code: 'stale'
		});
	});
});

describe('the op guard', () => {
	test('fromGap is an optional line index on play.seek and play.skip', () => {
		expect(parseRoomOp({ op: 'play.seek', turnId: 't1', toSec: 3, fromGap: 2 })).toEqual({
			op: 'play.seek',
			turnId: 't1',
			toSec: 3,
			fromGap: 2
		});
		expect(parseRoomOp({ op: 'play.skip', turnId: 't1', fromGap: 4 })).toEqual({
			op: 'play.skip',
			turnId: 't1',
			fromGap: 4
		});
		expect(parseRoomOp({ op: 'play.skip', turnId: 't1' })).toEqual({ op: 'play.skip', turnId: 't1' });
		for (const fromGap of [-1, 1.5, '2', null])
			expect(parseRoomOp({ op: 'play.seek', turnId: 't1', toSec: 3, fromGap })).toBeNull();
		const undo: PlaybackOp = { op: 'play.seek', turnId: 't1', toSec: 3, fromGap: 2, undo: true };
		expect(parseRoomOp(undo)).toEqual(undo);
		expect(parseRoomOp({ ...undo, undo: 1 })).toBeNull();
	});
});

describe('the room (playback-cmd)', () => {
	const media: Media = {
		id: 'm1',
		source: 'youtube',
		sourceRef: 'x',
		title: 'm1',
		durationSec: 120,
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		instrumentalRef: 'derived/stems/m1-instrumental.flac',
		songProfile: EMPTY_SONG_PROFILE
	};
	const entry = (id: string, seq: number): QueueEntry => ({
		id,
		mediaId: 'm1',
		singerId: id,
		status: 'queued',
		rotationSeq: seq,
		addedAt: seq,
		keyShift: 0
	});

	/** Maya's song is on stage, paused at `at` s so the playhead holds still; Ana, then Theo, wait. */
	function stage(at: number, breaksOf: StageBreaks = () => ({ lines, onsetsMs: [] })) {
		const state = new AuthoritativeState();
		state.hydrate([entry('maya', 1), entry('ana', 2), entry('theo', 3)], null);
		const gate = { locks: [] as RoomControl[], whoCanSkip: 'everyone' as 'everyone' | 'singer' };
		const ends: string[] = [];
		const deps = (actorSingerId: string): HubDeps => ({
			state,
			publish: () => {},
			mediaById: new Map([['m1', media]]),
			actorSingerId,
			onTurnEnded: (e, end) => ends.push(`${e.id}:${end}`),
			roomGate: (control) =>
				gate.locks.includes(control) ? ({ ok: false, code: 'locked' } as RoomGate) : { ok: true },
			getSettings: () => ({ room: { whoCanSkip: gate.whoCanSkip } }) as ReturnType<NonNullable<HubDeps['getSettings']>>
		});
		handlePlayerCommand({ cmd: 'play' }, deps('maya'));
		handlePlayerCommand({ cmd: 'pause' }, deps('maya'));
		handlePlayerCommand({ cmd: 'seek', entryId: 'maya', positionSec: at }, deps('maya'));
		const now = 1_000_000;
		const playback = createPlayback(
			createSigner(undefined, () => now),
			() => now,
			breaksOf
		);
		return { state, gate, ends, run: (who: string, op: PlaybackOp) => playback.run(op, deps(who)) };
	}
	const solo: PlaybackOp = { op: 'play.seek', turnId: 'maya', toSec: 0, fromGap: 2 };
	const outro: PlaybackOp = { op: 'play.skip', turnId: 'maya', fromGap: 4 };

	test('anyone can skip a solo: the song moves to 4 s before the next line, and the room hears the part', () => {
		const r = stage(52);
		expect(r.run('theo', solo)).toEqual({
			ok: true,
			notice: { key: 'notice.skipGap', turnId: 'maya', what: 'solo' }
		});
		expect(r.state.playback.positionSec).toBe(60);
		expect(r.state.playback.currentEntryId).toBe('maya');
	});

	test('a solo skip of someone else’s song is the skip control: the host’s Skip lock refuses it', () => {
		const r = stage(52);
		r.gate.locks = ['skip'];
		expect(r.run('theo', solo)).toEqual({ ok: false, code: 'locked' });
		expect(r.state.playback.positionSec).toBe(52);
		// Your own song is always yours.
		expect(r.run('maya', solo).ok).toBe(true);
	});

	test('the Pause lock leaves a solo skip open, and still holds a plain seek', () => {
		const r = stage(52);
		r.gate.locks = ['playback'];
		expect(r.run('theo', { op: 'play.seek', turnId: 'maya', toSec: 30 })).toEqual({ ok: false, code: 'locked' });
		expect(r.state.playback.positionSec).toBe(52);
		expect(r.run('theo', solo).ok).toBe(true);
		expect(r.state.playback.positionSec).toBe(60);
	});

	test('an intro skip rides the Skip lock too', () => {
		const r = stage(8);
		const intro: PlaybackOp = { op: 'play.seek', turnId: 'maya', toSec: 0, fromGap: 0 };
		r.gate.locks = ['skip'];
		expect(r.run('theo', intro)).toEqual({ ok: false, code: 'locked' });
		r.gate.locks = ['playback'];
		expect(r.run('theo', intro)).toEqual({
			ok: true,
			notice: { key: 'notice.skipGap', turnId: 'maya', what: 'intro' }
		});
	});

	test('a solo skip’s Undo is the skip control too: whoever may skip may take it back, under the Pause lock', () => {
		const back: PlaybackOp = { op: 'play.seek', turnId: 'maya', toSec: 52, fromGap: 2, undo: true };
		const r = stage(52);
		expect(r.run('theo', solo).ok).toBe(true);
		r.gate.locks = ['skip'];
		expect(r.run('ana', back)).toEqual({ ok: false, code: 'locked' });
		r.gate.locks = ['playback'];
		// No notice of its own: the room drops the skip’s.
		expect(r.run('ana', back)).toEqual({ ok: true });
		expect(r.state.playback.positionSec).toBe(52);
		r.gate.locks = [];
		expect(r.run('theo', solo).ok).toBe(true);
		r.gate.whoCanSkip = 'singer';
		expect(r.run('theo', back)).toEqual({ ok: false, code: 'not_yours' });
	});

	test('"Who can skip: the singer" holds every break skip, and leaves the singer’s own', () => {
		const r = stage(52);
		r.gate.whoCanSkip = 'singer';
		expect(r.run('theo', solo)).toEqual({ ok: false, code: 'not_yours' });
		expect(r.state.playback.positionSec).toBe(52);
		expect(r.run('maya', solo).ok).toBe(true);
		const end = stage(101);
		end.gate.whoCanSkip = 'singer';
		expect(end.run('theo', outro)).toEqual({ ok: false, code: 'not_yours' });
		expect(end.state.playback.currentEntryId).toBe('maya');
	});

	test('an outro skip ends the song as sung, with the skip’s notice and Undo', () => {
		const r = stage(101);
		const res = r.run('theo', outro);
		expect(res.ok && res.notice).toEqual({ key: 'notice.skipGap', turnId: 'maya', what: 'outro' });
		expect(res.ok && res.undo?.kind).toBe('skip');
		expect(r.state.playback.currentEntryId).toBe('ana');
		expect(r.ends).toEqual(['maya:finished']);
	});

	test('a plain skip still ends the turn as skipped', () => {
		const r = stage(101);
		expect(r.run('theo', { op: 'play.skip', turnId: 'maya' }).ok).toBe(true);
		expect(r.ends).toEqual(['maya:skipped']);
	});

	test('the outro skip rides the skip lock', () => {
		const r = stage(101);
		r.gate.locks = ['skip'];
		expect(r.run('theo', outro)).toEqual({ ok: false, code: 'locked' });
	});

	test('the lines not read yet: stale, and the song stays where it is', () => {
		const r = stage(52, () => null);
		expect(r.run('theo', solo)).toEqual({ ok: false, code: 'stale' });
		expect(r.state.playback.positionSec).toBe(52);
	});
});

describe('StageLyrics', () => {
	const file = {
		lines: [
			{ start: 20, end: 25, text: 'one', words: [{ word: 'one', start: 20, end: 25 }] },
			{ start: 40, end: 44, text: 'two', words: [{ word: 'two', start: 40, end: 44 }] }
		]
	};
	const song = (o: Partial<Media> = {}): Media => ({
		id: 'm1',
		source: 'youtube',
		sourceRef: 'x',
		title: 'm1',
		durationSec: 120,
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		songProfile: EMPTY_SONG_PROFILE,
		lyricsRef: 'derived/lyrics/m1.json',
		...o
	});
	const flush = () => new Promise((r) => setTimeout(r, 0));

	test('the stored file on the song’s clock, its offset applied as the TV’s doc has it', () => {
		expect(stageSpans(file, -500)).toEqual([
			{ start: 19.5, end: 24.5 },
			{ start: 39.5, end: 43.5 }
		]);
		expect(stageSpans('not a doc')).toBeNull();
	});

	test('read once per song, and again for a lyrics fix or a new offset', async () => {
		const reads: string[] = [];
		const s = new StageLyrics(async (ref) => (reads.push(ref), file));
		const m = song();
		s.load(m);
		expect(s.spans(m)).toBeNull();
		await flush();
		expect(s.spans(m)).toEqual([
			{ start: 20, end: 25 },
			{ start: 40, end: 44 }
		]);
		s.load(m);
		expect(reads).toHaveLength(1);
		const fixed = song({ lyricsOffsetMs: 1000 });
		expect(s.spans(fixed)).toBeNull();
		s.load(fixed);
		await flush();
		expect(reads).toHaveLength(2);
		expect(s.spans(fixed)?.[0]).toEqual({ start: 21, end: 26 });
	});

	test('a song with no lyrics, an unreadable file, or a stage moved on: no lines', async () => {
		const s = new StageLyrics(async () => {
			throw new Error('gone');
		});
		s.load(song());
		await flush();
		expect(s.spans(song())).toBeNull();
		const none = new StageLyrics(async () => file);
		none.load(song({ lyricsRef: undefined }));
		await flush();
		expect(none.spans(song({ lyricsRef: undefined }))).toBeNull();
		// The first song's file comes in after the stage moved on: it is not taken for the second's.
		const release: ((v: unknown) => void)[] = [];
		const slow = new StageLyrics(() => new Promise((r) => release.push(r)));
		slow.load(song());
		slow.load(song({ id: 'm2' }));
		release[0]!(file);
		await flush();
		expect(slow.spans(song({ id: 'm2' }))).toBeNull();
		release[1]!({ lines: [file.lines[1]] });
		await flush();
		expect(slow.spans(song({ id: 'm2' }))).toEqual([{ start: 40, end: 44 }]);
	});
});
