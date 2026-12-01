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
			op: 'add',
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

test('only the asker or the host may undo', () => {
	const { app, join, room } = harness();
	const maya = join('Maya', true);
	const ana = join('Ana', true);
	const theo = join('Theo', false);
	requestRemove(app, room, { singerId: maya.id }, theo.id, 60_000);
	expect(undoRemove(app, { singerId: ana.id }, theo.id)).toBe('forbidden');
	expect(undoRemove(app, { host: true }, theo.id)).toBe('undone');
});

test('a guest cannot remove someone here, or themselves; the host can remove someone here', async () => {
	const { app, released, join, room } = harness();
	const maya = join('Maya', true);
	const ana = join('Ana', true);
	expect(requestRemove(app, room, { singerId: maya.id }, ana.id)).toEqual({ refused: 'here' });
	expect(requestRemove(app, room, { singerId: maya.id }, maya.id)).toEqual({ refused: 'self' });
	expect(requestRemove(app, room, { singerId: maya.id }, 'nobody')).toEqual({ refused: 'unknown' });
	expect(listPeople(app, room, { host: true }).here.every((p) => p.canRemove)).toBe(true);

	expect(requestRemove(app, room, { host: true }, ana.id, 5)).toEqual({ held: true });
	await wait(20);
	expect(released).toEqual([ana.id]);
});

test('someone who comes back during the window stays, unless the host removed them', async () => {
	const { app, released, join, room } = harness();
	const maya = join('Maya', true);
	const theo = join('Theo', false);
	requestRemove(app, room, { singerId: maya.id }, theo.id, 5);
	app.presence.connect(theo.id);
	await wait(20);
	expect(released).toEqual([]);
});

test('someone back during a guest’s removal is listed again at once, and the hold is over (#1614)', () => {
	const { app, join, room } = harness();
	const maya = join('Maya', true);
	const theo = join('Theo', false);
	const asMaya = { singerId: maya.id };
	requestRemove(app, room, asMaya, theo.id, 60_000);
	expect(listPeople(app, room, asMaya).away.map((p) => p.id)).not.toContain(theo.id);
	app.presence.connect(theo.id);
	// The next poll lists him, here, without waiting out the hold.
	expect(listPeople(app, room, asMaya).here.map((p) => p.id)).toContain(theo.id);
	expect(undoRemove(app, asMaya, theo.id)).toBe('gone');
});

test('a host’s removal of someone who comes back keeps its hold (#1614)', () => {
	const { app, join, room } = harness();
	const maya = join('Maya', true);
	const theo = join('Theo', false);
	requestRemove(app, room, { host: true }, theo.id, 60_000);
	app.presence.connect(theo.id);
	expect(listPeople(app, room, { singerId: maya.id }).here.map((p) => p.id)).not.toContain(theo.id);
	expect(undoRemove(app, { host: true }, theo.id)).toBe('undone');
});

test('someone in another room is unknown here', () => {
	const { app, join, room } = harness();
	const maya = join('Maya', true);
	const other = app.rooms.create(NOW);
	const away = app.singers.create('Far', SINGER_COLORS[1], NOW, other.id);
	expect(requestRemove(app, room, { singerId: maya.id }, away.id)).toEqual({ refused: 'unknown' });
});
