// #5428 (slice 2): a queue command's rules as one pure decision on the room as read (`RoomRead`): plain rows and an op,
// no store, no hooks that write. The shell's own runs (the ledger, the job, the broadcast) are the hub tests'.
import { describe, expect, test } from 'bun:test';
import { decideQueue, type RoomRead } from '$lib/server/realtime/hub';
import { toQueueOp } from '$lib/server/realtime/line-cmd';
import { AuthoritativeState } from '$lib/server/state/store';
import {
	EMPTY_SONG_PROFILE,
	type ClientCommand,
	type EffectiveSettings,
	type Media,
	type QueueEntry,
	type QueueOp
} from '$lib/contract';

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
const entry = (id: string, singerId: string, n: number, mediaId = 'm1'): QueueEntry => ({
	id,
	mediaId,
	singerId,
	status: 'queued',
	rotationSeq: n,
	addedAt: n
});
const IDLE = new AuthoritativeState().playback;
/** One waiting song per guest (D-43); the rest of the settings no rule here reads. */
const ONE_EACH = { room: { songsPerGuest: 1 } } as unknown as EffectiveSettings;
const HOST = { by: { singerId: 'theo' }, since: '', locks: ['line' as const], all: false };

/** Maya and Theo each wait with a turn; Maya sends. Anything else is set per case. */
const room = (
	o: Partial<RoomRead> = {},
	entries = [entry('maya1', 'maya', 1), entry('theo1', 'theo', 2)]
): RoomRead => ({
	state: { entries, playback: IDLE, stageTurns: 0 },
	mediaById: new Map(['m1', 'm2'].map((id) => [id, media(id)])),
	actorSingerId: 'maya',
	...o
});
const cmd = (op: QueueOp, clientOpId = 'c1'): ClientCommand => ({ clientOpId, op });
const add = (id: string, mediaId = 'm2'): QueueOp => ({
	op: 'line.add',
	entry: { id, mediaId, singerId: 'maya', status: 'queued', rotationSeq: 0, addedAt: 1 }
});

describe('decideQueue', () => {
	test('a remove of a turn already gone is re-acked to its sender alone: nothing moved, so no resync', () => {
		expect(decideQueue(cmd({ op: 'line.remove', id: 'gone' }), room())).toEqual({
			kind: 'reack',
			record: false,
			resync: false
		});
	});

	test('a sender who never joined is refused `not_joined`', () => {
		const d = decideQueue(cmd({ op: 'line.move', id: 'theo1', toIdx: 0 }), room({ actorSingerId: undefined }));
		expect(d).toMatchObject({ kind: 'refused', refused: { code: 'not_joined' } });
	});

	test('a server-owned op is refused', () => {
		const d = decideQueue(cmd({ op: 'status', id: 'maya1', status: 'playing' }), room());
		expect(d).toMatchObject({ kind: 'refused', refused: { code: 'bad_request' } });
	});

	test('a refused op the ledger already applied is re-acked with a resync, never refused', () => {
		const d = decideQueue(cmd({ op: 'line.move', id: 'gone', toIdx: 0 }), room({ hasOp: (id) => id === 'c1' }));
		expect(d).toEqual({ kind: 'reack', record: false, resync: true });
		const fresh = decideQueue(cmd({ op: 'line.move', id: 'gone', toIdx: 0 }), room({ hasOp: () => false }));
		expect(fresh).toMatchObject({ kind: 'refused', refused: { code: 'stale' } });
	});

	test('a re-add of a turn still waiting is re-acked and entered in the ledger: it keeps its place (#5228)', () => {
		const d = decideQueue(cmd(add('maya1', 'm1')), room());
		expect(d).toEqual({ kind: 'reack', record: true, resync: true });
	});

	test('a new turn applies once its song is made, as the sender’s', () => {
		expect(decideQueue(cmd(add('maya2')), room())).toEqual({
			kind: 'apply',
			prepare: { mediaId: 'm2', singerId: 'maya' }
		});
	});

	test('a resend the ledger knows books nothing new: no limit, no job', () => {
		const d = decideQueue(cmd(add('maya2')), room({ hasOp: () => true, getSettings: () => ONE_EACH }));
		expect(d).toEqual({ kind: 'apply' });
	});

	test('a new turn past the songs per guest is refused before any job is filed (D-43)', () => {
		const d = decideQueue(cmd(add('maya2')), room({ getSettings: () => ONE_EACH }));
		expect(d).toMatchObject({ kind: 'refused', refused: { code: 'pick_limit' } });
	});

	test('a swap of someone else’s turn makes the song for that turn’s singer (#4728)', () => {
		const swap: QueueOp = { op: 'line.swap', id: 'theo1', mediaId: 'm2', keyShift: 0, guideLevel: null };
		expect(decideQueue(cmd(swap), room())).toEqual({ kind: 'apply', prepare: { mediaId: 'm2', singerId: 'theo' } });
	});

	test('a move makes nothing: it applies as it is', () => {
		expect(decideQueue(cmd({ op: 'line.move', id: 'theo1', toIdx: 0 }), room())).toEqual({ kind: 'apply' });
	});

	test('the host’s lock on the line refuses a move of someone else’s turn (D-04)', () => {
		const locked = room({ roomGate: () => ({ ok: false, code: 'locked', host: HOST }) });
		const d = decideQueue(cmd({ op: 'line.move', id: 'theo1', toIdx: 0 }), locked);
		expect(d).toMatchObject({ kind: 'refused', refused: { code: 'locked' } });
	});
});

describe('toQueueOp', () => {
	test('a move of your own turn to where it already is applies nothing (D-38)', () => {
		const rows = [entry('maya1', 'maya', 1), entry('maya2', 'maya', 2, 'm2')];
		expect(toQueueOp({ op: 'line.move-mine', turnId: 'maya2', toMineIndex: 1 }, room({}, rows), { now: 0 })).toEqual({
			ok: true,
			op: null
		});
	});

	test('an add names no key: the one this singer last sang the song in comes with it (D-37)', () => {
		const t = toQueueOp({ op: 'line.add', turnId: 'maya2', songId: 'm2' }, room(), {
			now: 5,
			rememberedKey: () => 2
		});
		expect(t).toMatchObject({ ok: true, op: { op: 'line.add', entry: { singerId: 'maya', keyShift: 2, addedAt: 5 } } });
	});
});
