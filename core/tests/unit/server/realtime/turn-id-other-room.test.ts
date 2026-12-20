// #5706: phones mint turn ids, so an add can name an id another room's line still holds on disk. Accepted, its line
// write fails on the key every retry, and holds back every later change to this room's line. It is refused instead.
import { expect, test } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { serverHub } from '$lib/server/app-wiring';
import type { HubDeps } from '$lib/server/realtime/hub';
import { validateCommand } from '$lib/server/realtime/queue-refusals';
import { AuthoritativeState } from '$lib/server/state/store';
import { sqlitePersistence } from '$lib/server/state/persistence-repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { EMPTY_SONG_PROFILE, type ClientCommand, type Media, type QueueEntry } from '$lib/contract';

const media: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
};
const turn = (id: string, singerId: string): QueueEntry =>
	({ id, mediaId: 'm1', singerId, status: 'queued', rotationSeq: -1, addedAt: 1 }) as QueueEntry;
const add = (id: string): ClientCommand => ({ clientOpId: 'c1', op: { op: 'line.add', entry: turn(id, 's1') } });

function rooms() {
	const db = seedRows(migratedDb(), { media: ['m1'], rooms: ['room-a', 'room-b'] });
	// Room B's line, on disk, holds turn x.
	const b = new AuthoritativeState(sqlitePersistence(db, 'room-b'));
	b.applyQueueOp({ op: 'line.add', entry: turn('x', 'sb') });
	b.flushNow();
	const state = new AuthoritativeState(sqlitePersistence(db, 'room-a'));
	const app = {
		rooms: new RoomRepository(db),
		activeRoomId: 'room-a',
		state,
		mediaById: new Map([['m1', media]]),
		now: () => 0,
		pendingDeletes: new Set()
	};
	return { deps: serverHub(app as never, 's1') as HubDeps };
}

test("an add naming a turn id another room's line holds is refused", () => {
	const { deps } = rooms();
	expect(deps.turnIdElsewhere!('x')).toBe(true);
	expect(validateCommand(add('x'), deps)).toBe('entry id already taken: x');
});

test('an id only this room knows, or nobody does, is not held elsewhere', () => {
	const { deps } = rooms();
	expect(deps.turnIdElsewhere!('fresh')).toBe(false);
	deps.state.applyQueueOp({ op: 'line.add', entry: turn('mine', 's1') });
	(deps.state as AuthoritativeState).flushNow();
	expect(deps.turnIdElsewhere!('mine')).toBe(false);
});
