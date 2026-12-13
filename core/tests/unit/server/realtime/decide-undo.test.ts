// #5428 (slice 3): whether a line Undo may run, as one pure decision on the room as read (`RoomRead`): plain rows and
// a token's signed data, no signer, no hooks that write. The shell's own runs (the token spent, the inverse applied)
// are line-undo.test.ts's.
import { describe, expect, test } from 'bun:test';
import type { RoomRead } from '$lib/server/realtime/hub';
import { decideUndo, type Signed, type UndoDecision } from '$lib/server/realtime/line-undo';
import { AuthoritativeState } from '$lib/server/state/store';
import { EMPTY_SONG_PROFILE, type EffectiveSettings, type Media, type QueueEntry } from '$lib/contract';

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
const entry = (id: string, singerId: string, n: number, more: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq: n,
	addedAt: n,
	...more
});
const IDLE = new AuthoritativeState().playback;
const ONE_EACH = { room: { songsPerGuest: 1 } } as unknown as EffectiveSettings;
const HOST = { by: { singerId: 'theo' }, since: '', locks: ['line' as const], all: false };

/** Maya and Theo each wait with a turn on stage count 3; Maya undoes. Anything else is set per case. */
const room = (
	o: Partial<RoomRead> = {},
	entries = [entry('maya1', 'maya', 1), entry('theo1', 'theo', 2)]
): RoomRead => ({
	state: { entries, playback: IDLE, stageTurns: 3 },
	mediaById: new Map(['m1', 'm2'].map((id) => [id, media(id)])),
	actorSingerId: 'maya',
	...o
});
const token = (o: Partial<Signed>): Signed => ({
	kind: 'move',
	turnId: 'maya1',
	before: { prevId: null, nextId: null },
	epochNowTurnId: null,
	stage: 3,
	by: 'maya',
	...o
});
const EXPIRED: UndoDecision = { kind: 'refused', code: 'undo_expired' };
const kept = entry('maya2', 'maya', 3, { mediaId: 'm2' });

describe('decideUndo', () => {
	test('a token minted before the stage changed hands is expired', () => {
		expect(decideUndo(token({ stage: 2 }), room(), 'maya', undefined)).toEqual(EXPIRED);
	});

	test('a move applies against the line as it is; one of a turn no longer waiting is expired', () => {
		expect(decideUndo(token({}), room(), 'maya', undefined)).toEqual({ kind: 'apply' });
		expect(decideUndo(token({ turnId: 'gone' }), room(), 'maya', undefined)).toEqual(EXPIRED);
	});

	test("someone else's move is undone only by one who may change the line", () => {
		const locked = room({ actorSingerId: 'zoe', roomGate: () => ({ ok: false, code: 'locked', host: HOST }) });
		expect(decideUndo(token({}), locked, 'zoe', undefined)).toEqual({ kind: 'refused', code: 'locked' });
	});

	test('a step-out is undone only while the turn is still out', () => {
		const out = room({}, [entry('maya1', 'maya', 1, { outAt: 5 })]);
		expect(decideUndo(token({ kind: 'step-out' }), out, 'maya', undefined)).toEqual({ kind: 'apply' });
		expect(decideUndo(token({ kind: 'step-out' }), room(), 'maya', undefined)).toEqual(EXPIRED);
	});

	test('your song change is yours alone, and its song back is filed again for you', () => {
		const swap = token({ kind: 'swap', prevSongId: 'm2' });
		expect(decideUndo(swap, room(), 'maya', undefined)).toEqual({
			kind: 'apply',
			prepare: { mediaId: 'm2', singerId: 'maya' }
		});
		expect(decideUndo(swap, room({ actorSingerId: 'theo' }), 'theo', undefined)).toEqual({
			kind: 'refused',
			code: 'not_yours'
		});
		expect(decideUndo(swap, room({ isDeleting: (id) => id === 'm2' }), 'maya', undefined)).toEqual(EXPIRED);
	});

	test('a removed turn comes back with its song filed, while it is still gone and its row is kept', () => {
		const remove = token({ kind: 'remove', turnId: 'maya2' });
		expect(decideUndo(remove, room(), 'maya', kept)).toEqual({
			kind: 'apply',
			prepare: { mediaId: 'm2', singerId: 'maya' }
		});
		expect(decideUndo(remove, room(), 'maya', undefined)).toEqual(EXPIRED);
		const back = room({}, [entry('maya2', 'maya', 3)]);
		expect(decideUndo(remove, back, 'maya', kept)).toEqual(EXPIRED);
	});

	test("a turn back is refused when its singer left, and past the singer's songs per guest", () => {
		const remove = token({ kind: 'remove', turnId: 'maya2' });
		expect(decideUndo(remove, room({ inRoom: () => false }), 'maya', kept)).toEqual(EXPIRED);
		const full = room({ getSettings: () => ONE_EACH });
		expect(decideUndo(remove, full, 'maya', kept)).toEqual({ kind: 'refused', code: 'pick_limit' });
	});
});
