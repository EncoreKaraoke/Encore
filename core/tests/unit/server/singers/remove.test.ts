// ENC-API-067 (D-24): removing someone, at once, and its 10 s restore. Who may (the `people` room control, D-02), what a
// removal does (their turns, the stage, the host, their phone told first) and what a restore puts back.
import { test, expect } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { assertNameFree, doJoin } from '$lib/server/singers/join';
import { listPeople, removePerson, restorePerson } from '$lib/server/singers/remove';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { join as joinRequest } from '$lib/server/singers/join-request';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { PlayTracker } from '$lib/server/media/plays';
import { createSigner } from '$lib/server/signed-token';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { serverHub } from '$lib/server/app';
import { REMOVE_UNDO_MS, EMPTY_SONG_PROFILE, isWaiting, type Media, type QueueEntry } from '$lib/contract';
import type { RoomNotice } from '$lib/contract/socket';
import type { HubApp } from '$lib/server/app-wiring';
import type { SingersRoomDeps } from '$lib/server/singers/deps';
import { resolveCaller, type CallerDeps } from '$lib/server/http/caller';

const T0 = 1_700_000_000_000;

/** The active room, past H-03's Start the party: the hold before it is always on (CLN-001). */
function started(rooms: RoomRepository): string {
	const room = rooms.ensureActive(T0);
	rooms.start(room.id, T0);
	return room.id;
}

function harness() {
	const db = seedRows(migratedDb(), { people: ['p-theo'] });
	const rooms = new RoomRepository(db);
	let now = T0;
	/** Every side effect, in the order it happened: the removed phone must hear first. */
	const log: string[] = [];
	const notices: RoomNotice[] = [];
	const app = {
		state: new AuthoritativeState(),
		singers: new SingerRepository(db),
		rooms,
		activeRoomId: started(rooms),
		presence: new PresenceTracker(),
		plays: new PlayTracker(() => {}),
		settings: new SettingsRepository(db),
		mediaById: new Map<string, Media>(),
		signer: createSigner(undefined, () => now),
		workerHub: { canMake: () => true, canFetch: () => true, dispatch: () => {} },
		// The night log and the job queue are not what this tests: every call answers nothing, and a turn counts nothing.
		nights: new Proxy(
			{},
			{ get: (_, k) => (k === 'take' ? () => ({ keyChanges: 0, cheerers: new Map() }) : () => undefined) }
		),
		jobs: new Proxy({}, { get: () => () => [] }),
		publish: (e: { type: string }) => log.push(`publish ${e.type}`),
		serverHub: (actor?: string) => serverHub(app as unknown as HubApp, actor),
		outbox: {
			...quietOutbox(),
			releaseSinger: (id: string) => log.push(`release ${id}`),
			removedYou: (id: string, by: { singerId: string }) => log.push(`removed-you ${id} by ${by.singerId}`),
			roomChanged: (...n: RoomNotice[]) => notices.push(...n)
		},
		now: () => now
	} as unknown as SingersRoomDeps & HubApp & CallerDeps & Parameters<typeof joinRequest>[0];
	const join = (name: string, online = true) => {
		const s = doJoin(app, { displayName: name, slot: 1 }).singer;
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
	const line = () =>
		app.state.entries
			.filter(isWaiting)
			.sort((a, b) => a.rotationSeq - b.rotationSeq)
			.map((e) => e.id);
	const advance = (ms: number) => (now += ms);
	return { app, log, notices, join, queue, line, advance, room: app.activeRoomId };
}

test('a removal is at once: their phone hears first, then their turns go, the name is free, the room is told', () => {
	const { app, log, notices, join, queue, line, room } = harness();
	const maya = join('Maya');
	const theo = join('Theo', false);
	queue('t1', theo.id);
	queue('m1', maya.id);
	queue('t2', theo.id);
	expect(listPeople(app, room, { singerId: maya.id }).away).toMatchObject([{ id: theo.id, songs: 2, canRemove: true }]);

	log.length = 0;
	const r = removePerson(app, room, { singerId: maya.id }, theo.id);
	expect(r).toMatchObject({ undo: expect.any(String) });
	expect(log[0], 'room.removed-you before any other delta').toBe(`removed-you ${theo.id} by ${maya.id}`);
	expect(log).toContain(`release ${theo.id}`);
	expect(line()).toEqual(['m1']);
	expect(app.singers.bySessionToken(theo.sessionToken)).toBeNull();
	expect(() => assertNameFree(app, room, 'Theo')).not.toThrow();
	expect(notices).toMatchObject([{ key: 'notice.person', by: { singerId: maya.id }, name: 'Theo' }]);
});

test('restore within 10 s puts the person and their turns back in place, with the same phone', () => {
	const { app, join, queue, line, advance, room } = harness();
	const maya = join('Maya');
	const theo = join('Theo', false);
	queue('t1', theo.id);
	queue('m1', maya.id);
	queue('t2', theo.id);
	queue('m2', maya.id);
	const before = line();
	const r = removePerson(app, room, { singerId: maya.id }, theo.id) as { undo: string };
	advance(REMOVE_UNDO_MS - 1);
	expect(restorePerson(app, { singerId: maya.id }, r.undo, theo.id)).toBe('restored');
	expect(line()).toEqual(before);
	expect(app.singers.bySessionToken(theo.sessionToken)?.id).toBe(theo.id);
	// Single use.
	expect(restorePerson(app, { singerId: maya.id }, r.undo, theo.id)).toBe('expired');
});

test('#6222: a removal ends the person grants, and its Undo does not bring them back', () => {
	const { app, join, room } = harness();
	const maya = join('Maya');
	const theo = join('Theo');
	const priya = join('Priya');
	app.rooms.takeHost(room, maya.id, T0);
	app.rooms.setHostLocks(room, ['skip']);
	app.rooms.setGrants(room, theo.id, ['skip']);
	app.rooms.setGrants(room, priya.id, ['sound']);
	const r = removePerson(app, room, { singerId: maya.id }, theo.id) as { undo: string };
	expect(app.rooms.host(room)?.grants).toEqual({ [priya.id]: ['sound'] });
	expect(restorePerson(app, { singerId: maya.id }, r.undo, theo.id)).toBe('restored');
	expect(app.rooms.host(room)?.grants).toEqual({ [priya.id]: ['sound'] });
});

test('restore is refused once the window is gone, for a forged token, or for another person', () => {
	const { app, join, queue, line, advance, room } = harness();
	const maya = join('Maya');
	const theo = join('Theo', false);
	const ana = join('Ana', false);
	queue('t1', theo.id);
	const r = removePerson(app, room, { singerId: maya.id }, theo.id) as { undo: string };
	expect(
		restorePerson(
			app,
			{ singerId: maya.id },
			createSigner().sign('person-restore', { singerId: theo.id, by: maya.id }, 9_000),
			theo.id
		)
	).toBe('expired');
	expect(restorePerson(app, { singerId: maya.id }, r.undo, ana.id)).toBe('expired');
	advance(REMOVE_UNDO_MS + 2_001);
	expect(restorePerson(app, { singerId: maya.id }, r.undo, theo.id)).toBe('expired');
	expect(line()).toEqual([]);
});

test('with no host anyone joined may restore; with `people` locked only the remover or the host', () => {
	const { app, join, room } = harness();
	const maya = join('Maya');
	const ana = join('Ana');
	const theo = join('Theo', false);
	const r1 = removePerson(app, room, { singerId: maya.id }, theo.id) as { undo: string };
	expect(restorePerson(app, { singerId: ana.id }, r1.undo, theo.id)).toBe('restored');

	app.rooms.takeHost(room, maya.id, T0);
	app.rooms.setHostLocks(room, ['people']);
	const r2 = removePerson(app, room, { singerId: maya.id }, theo.id) as { undo: string };
	expect(restorePerson(app, { singerId: ana.id }, r2.undo, theo.id)).toBe('forbidden');
	// An admin session alone grants nothing in room controls (API-07).
	expect(restorePerson(app, { host: true }, r2.undo, theo.id)).toBe('forbidden');
	expect(restorePerson(app, { singerId: maya.id }, r2.undo, theo.id)).toBe('restored');
});

test('who may remove: never yourself, nobody unknown, no admin session alone, nobody under a locked `people`', () => {
	const { app, join, room } = harness();
	const maya = join('Maya');
	const ana = join('Ana');
	const theo = join('Theo', false);
	expect(removePerson(app, room, { singerId: maya.id }, maya.id)).toEqual({ refused: 'self' });
	expect(removePerson(app, room, { singerId: maya.id }, 'nobody')).toEqual({ refused: 'unknown' });
	expect(removePerson(app, room, { host: true }, ana.id)).toEqual({ refused: 'locked' });
	app.rooms.takeHost(room, maya.id, T0);
	app.rooms.setHostLocks(room, ['people']);
	expect(removePerson(app, room, { singerId: ana.id }, theo.id)).toEqual({ refused: 'locked' });
	expect(listPeople(app, room, { singerId: ana.id }).away).toMatchObject([{ id: theo.id, canRemove: false }]);
	expect(removePerson(app, room, { singerId: maya.id }, theo.id)).toMatchObject({ undo: expect.any(String) });
});

test('removing the host clears the host', () => {
	const { app, join, room } = harness();
	const maya = join('Maya');
	const ana = join('Ana');
	app.rooms.takeHost(room, ana.id, T0);
	expect(removePerson(app, room, { singerId: maya.id }, ana.id)).toMatchObject({ undo: expect.any(String) });
	expect(app.rooms.host(room)).toBeNull();
});

test('removing the singer on stage skips the song first, under the skip rules', () => {
	const { app, join, queue, room } = harness();
	const maya = join('Maya');
	const theo = join('Theo');
	queue('t1', theo.id);
	queue('m1', maya.id);
	handlePlayerCommand({ cmd: 'play' }, serverHub(app, theo.id));
	expect(app.state.playback.currentEntryId).toBe('t1');

	app.settings.setRoom({ whoCanSkip: 'singer' }, room);
	expect(removePerson(app, room, { singerId: maya.id }, theo.id)).toEqual({ refused: 'not_yours' });
	expect(app.state.playback.currentEntryId).toBe('t1');

	app.settings.setRoom({ whoCanSkip: 'everyone' }, room);
	// #3956 follow-up: a host's skip lock refuses it as locked, read off the skip's own code.
	const ana = join('Ana');
	app.rooms.takeHost(room, ana.id, T0);
	app.rooms.setHostLocks(room, ['skip']);
	expect(removePerson(app, room, { singerId: maya.id }, theo.id)).toEqual({ refused: 'locked' });
	expect(app.state.playback.currentEntryId).toBe('t1');
	app.rooms.setHostLocks(room, []);

	expect(removePerson(app, room, { singerId: maya.id }, theo.id)).toMatchObject({ undo: expect.any(String) });
	expect(app.state.playback.currentEntryId).toBe('m1');
});

test('restore only from inside the removed person’s room: anyone else is not_found, and the token stays good', () => {
	const { app, join, queue, line, room } = harness();
	const maya = join('Maya');
	const theo = join('Theo', false);
	queue('t1', theo.id);
	const r = removePerson(app, room, { singerId: maya.id }, theo.id) as { undo: string };
	const other = app.rooms.create(T0);
	const far = app.singers.create('Far', 2, T0, other.id);
	expect(restorePerson(app, { singerId: far.id }, r.undo, theo.id)).toBe('not_found');
	expect(restorePerson(app, { singerId: 'nobody' }, r.undo, theo.id)).toBe('not_found');
	expect(line()).toEqual([]);
	expect(restorePerson(app, { singerId: maya.id }, r.undo, theo.id)).toBe('restored');
	expect(line()).toEqual(['t1']);
});

test('restore is refused as a duplicate while someone who joined in the window holds the name; never two Theos', () => {
	const { app, join, queue, line, room } = harness();
	const maya = join('Maya');
	const theo = join('Theo', false);
	queue('t1', theo.id);
	const r = removePerson(app, room, { singerId: maya.id }, theo.id) as { undo: string };
	// The name was free at once: Theo's phone joins again as "theo" inside the 10 s.
	const again = join('theo');
	expect(restorePerson(app, { singerId: maya.id }, r.undo, theo.id)).toBe('duplicate');
	expect(app.singers.bySessionToken(theo.sessionToken)).toBeNull();
	expect(line()).toEqual([]);
	expect(listPeople(app, room, { singerId: maya.id }).here.filter((p) => /theo/i.test(p.displayName))).toHaveLength(1);
	// Not spent: once the name is free again, inside the window, the same Undo still lands.
	removePerson(app, room, { singerId: maya.id }, again.id);
	expect(restorePerson(app, { singerId: maya.id }, r.undo, theo.id)).toBe('restored');
	expect(line()).toEqual(['t1']);
});

test('someone in another room is unknown here', () => {
	const { app, join, room } = harness();
	const maya = join('Maya');
	const other = app.rooms.create(T0);
	const far = app.singers.create('Far', 2, T0, other.id);
	expect(removePerson(app, room, { singerId: maya.id }, far.id)).toEqual({ refused: 'unknown' });
});

test('#4740 review: restore is refused while the removed kept person is in the room again, under any name', () => {
	const { app, join, room } = harness();
	const maya = join('Maya');
	const theo = app.singers.create('Theo', 2, T0, room, 'p-theo');
	app.presence.connect(theo.id);
	const r = removePerson(app, room, { singerId: maya.id }, theo.id) as { undo: string };
	// Theo's kept phone joins again inside the window, under a new name: putting Theo back would make two of him.
	const again = app.singers.create('Ted', 2, T0, room, 'p-theo');
	app.presence.connect(again.id);
	expect(restorePerson(app, { singerId: maya.id }, r.undo, theo.id)).toBe('duplicate');
	expect(app.singers.bySessionToken(theo.sessionToken)).toBeNull();
});

test('#5301: restore is refused once the removed guest has joined again from the same phone, under any name', () => {
	const { app, join, room } = harness();
	const maya = join('Maya');
	const sam = join('Sam');
	const r = removePerson(app, room, { singerId: maya.id }, sam.id) as { undo: string };
	// Sam's phone still sends the `encore_singer` cookie the removal ended, and joins again as Samuel.
	const jar = { get: (n: string) => (n === SESSION_COOKIE ? sam.sessionToken : undefined), set: () => {} };
	const url = new URL('http://x/api/join');
	const body = { opId: 'op-1', code: app.rooms.byId(room)!.code, name: 'Samuel', slot: 2 } as const;
	const request = new Request(url);
	const locals = { caller: resolveCaller(app, { cookies: jar, request, url }) };
	expect(joinRequest(app, body as never, jar, { request, url, locals }, '10.0.0.1').ok).toBe(true);
	expect(restorePerson(app, { singerId: maya.id }, r.undo, sam.id)).toBe('duplicate');
	expect(app.singers.bySessionToken(sam.sessionToken)).toBeNull();
});
