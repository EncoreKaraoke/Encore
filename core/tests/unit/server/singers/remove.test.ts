// Removing someone on the People page (proposal 50): who may, what waits out the Undo window, and what a removal frees.
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { assertNameFree, doJoin, NameTakenError } from '$lib/server/singers/join';
import { listPeople, requestRemove, undoRemove } from '$lib/server/singers/remove';
import { SingerRepository } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { PlayTracker } from '$lib/server/media/plays';
import { EMPTY_SONG_PROFILE, SINGER_COLORS, type Media, type QueueEntry, type ServerEvent } from '$lib/contract';
import type { EncoreApp } from '$lib/server/app';

const NOW = 1_700_000_000_000;

function harness() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const published: ServerEvent[] = [];
	const released: string[] = [];
	const app = {
		state: new AuthoritativeState(),
		singers: new SingerRepository(db),
		rooms,
		activeRoomId: rooms.ensureActive(NOW).id,
		presence: new PresenceTracker(),
		plays: new PlayTracker(() => {}),
		settings: new SettingsRepository(db),
		mediaById: new Map<string, Media>(),
		publish: (e: ServerEvent) => published.push(e),
		releaseSinger: (id: string) => released.push(id),
		now: () => NOW
	} as unknown as EncoreApp;
	const join = (name: string, online: boolean) => {
		const s = doJoin(app, { displayName: name, color: SINGER_COLORS[0] }).singer;
		if (online) app.presence.connect(s.id);
		return s;
	};
	const queue = (id: string, singerId: string) => {
		app.mediaById.set(id, {
			id,
			source: 'youtube',
			sourceRef: 'x',
			title: id,
			durationSec: 100,
			stemStatus: 'ready',
			lyricsStatus: 'ready',
			instrumentalRef: `derived/stems/${id}.flac`,
			songProfile: EMPTY_SONG_PROFILE
		});
		app.state.applyQueueOp({
			op: 'line.add',
			entry: { id, mediaId: id, singerId, status: 'queued', rotationSeq: -1, addedAt: 1 } as QueueEntry
		});
	};
	return { app, published, released, join, queue, room: app.activeRoomId };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('a guest removes someone away: their songs leave, the night ends, the name is free', async () => {
	const { app, published, released, join, queue, room } = harness();
	const maya = join('Maya', true);
	const theo = join('Theo', false);
	queue('t1', theo.id);
	queue('t2', theo.id);
	queue('m1', maya.id);

	const people = listPeople(app, room, { singerId: maya.id });
	expect(people.away).toMatchObject([{ id: theo.id, songs: 2, canRemove: true }]);
	expect(people.here).toMatchObject([{ id: maya.id, canRemove: false }]);

	expect(requestRemove(app, room, { singerId: maya.id }, theo.id, 5)).toEqual({ held: true });
	// Held: still in the queue and the room, but off the list.
	expect(app.state.entries).toHaveLength(3);
	expect(listPeople(app, room, { singerId: maya.id }).away).toEqual([]);

	await wait(20);
	expect(app.state.entries.map((e) => e.id)).toEqual(['m1']);
	expect(released).toEqual([theo.id]);
	expect(published).toContainEqual({ type: 'singer:left', singerId: theo.id });
	expect(app.singers.byId(theo.id)?.sessionToken).not.toBe(theo.sessionToken);
	expect(() => assertNameFree(app, room, 'Theo')).not.toThrow();
});

test('Undo inside the window keeps everything', async () => {
	const { app, join, queue, room } = harness();
	const maya = join('Maya', true);
	const theo = join('Theo', false);
	queue('t1', theo.id);
	requestRemove(app, room, { singerId: maya.id }, theo.id, 5);
	expect(undoRemove(app, { singerId: maya.id }, theo.id)).toBe('undone');
	await wait(20);
	expect(app.state.entries.map((e) => e.id)).toEqual(['t1']);
	expect(() => assertNameFree(app, room, 'Theo')).toThrow(NameTakenError);
	expect(undoRemove(app, { singerId: maya.id }, theo.id)).toBe('gone');
});

test('with no host, anyone joined may undo; with `people` locked, only the asker or the host may', () => {
	const { app, join, room } = harness();
	const maya = join('Maya', true);
	const ana = join('Ana', true);
	const theo = join('Theo', false);
	requestRemove(app, room, { singerId: maya.id }, theo.id, 60_000);
	expect(undoRemove(app, { singerId: ana.id }, theo.id)).toBe('undone');

	app.rooms.takeHost(room, maya.id, NOW);
	requestRemove(app, room, { singerId: maya.id }, theo.id, 60_000);
	app.rooms.setHostLocks(room, ['people']);
	expect(undoRemove(app, { singerId: ana.id }, theo.id)).toBe('forbidden');
	// An admin session alone grants nothing in room controls (API-07).
	expect(undoRemove(app, { host: true }, theo.id)).toBe('forbidden');
	expect(undoRemove(app, { singerId: maya.id }, theo.id)).toBe('undone');
});

test('anyone joined removes someone here or away, never themselves; an admin session alone may not (API-07)', async () => {
	const { app, released, join, room } = harness();
	const maya = join('Maya', true);
	const ana = join('Ana', true);
	expect(requestRemove(app, room, { singerId: maya.id }, maya.id)).toEqual({ refused: 'self' });
	expect(requestRemove(app, room, { singerId: maya.id }, 'nobody')).toEqual({ refused: 'unknown' });
	expect(requestRemove(app, room, { host: true }, ana.id)).toEqual({ refused: 'locked' });
	expect(listPeople(app, room, { host: true }).here.some((p) => p.canRemove)).toBe(false);
	expect(listPeople(app, room, { singerId: maya.id }).here.map((p) => [p.id, p.canRemove])).toEqual([
		[maya.id, false],
		[ana.id, true]
	]);

	expect(requestRemove(app, room, { singerId: maya.id }, ana.id, 5)).toEqual({ held: true });
	await wait(20);
	expect(released).toEqual([ana.id]);
});

test('with `people` locked a guest is refused `locked` and sees no Remove; the host still removes', async () => {
	const { app, released, join, room } = harness();
	const maya = join('Maya', true);
	const ana = join('Ana', true);
	const theo = join('Theo', false);
	app.rooms.takeHost(room, maya.id, NOW);
	app.rooms.setHostLocks(room, ['people']);
	expect(requestRemove(app, room, { singerId: ana.id }, theo.id)).toEqual({ refused: 'locked' });
	expect(listPeople(app, room, { singerId: ana.id }).away).toMatchObject([{ id: theo.id, canRemove: false }]);
	expect(requestRemove(app, room, { singerId: maya.id }, theo.id, 5)).toEqual({ held: true });
	await wait(20);
	expect(released).toEqual([theo.id]);
});

test('removing the host ends the hosting: its locks go with it', async () => {
	const { app, join, room } = harness();
	const maya = join('Maya', true);
	const ana = join('Ana', true);
	app.rooms.takeHost(room, ana.id, NOW);
	expect(requestRemove(app, room, { singerId: maya.id }, ana.id, 5)).toEqual({ held: true });
	await wait(20);
	expect(app.rooms.host(room)).toBeNull();
});

test('someone in another room is unknown here', () => {
	const { app, join, room } = harness();
	const maya = join('Maya', true);
	const other = app.rooms.create(NOW);
	const away = app.singers.create('Far', 2, NOW, other.id);
	expect(requestRemove(app, room, { singerId: maya.id }, away.id)).toEqual({ refused: 'unknown' });
});
