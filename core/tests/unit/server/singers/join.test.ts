// join -> singer:joined broadcast -> singer appears (validated via doJoin).
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { doJoin, NameTakenError, RoomNotFoundError } from '$lib/server/singers/join';
import { SingerRepository } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { HostKey } from '$lib/server/host-key';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SINGER_COLORS, type QueueEntry, type ServerEvent } from '$lib/contract';
import { legacySlotColor, slotOfLegacyColor } from '$lib/ws/legacy-adapter';
import { LocalLibrary } from '$lib/server/media/local';
import { YouTubeResolver } from '$lib/server/media/youtube';
import { SpotifyResolver } from '$lib/server/media/spotify-resolver';
import { createPopularityTracker } from '$lib/server/media/popularity';
import { MediaRepository } from '$lib/server/media/repository';
import { JobRepository } from '$lib/server/jobs/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { JobReaper } from '$lib/server/jobs/reaper';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { SavedWorkers } from '$lib/server/jobs/saved-workers';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { LocalMediaStore } from '$lib/server/media/store';
import { PendingDeletes } from '$lib/server/media/library-manage';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { PlayTracker } from '$lib/server/media/plays';
import type { EncoreApp } from '$lib/server/app';
import { AttemptLedger } from '$lib/server/jobs/attempts';
import { PlayLog } from '$lib/server/media/play-log';
import { NightLog } from '$lib/server/nights/repository';
import { Playlists } from '$lib/server/playlists/repository';
import { Crates } from '$lib/server/crates/repository';
import { SearchLog } from '$lib/server/songs/search-log';
import { createSigner } from '$lib/server/signed-token';
import { RoomChecks } from '$lib/server/checks/service';
import { SurpriseHolds } from '$lib/server/realtime/surprise';
import { createPhases } from '$lib/server/realtime/phases';

function appHarness(): { app: EncoreApp; published: ServerEvent[]; rooms: RoomRepository; activeRoomId: string } {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const activeRoomId = rooms.ensureActive(1_700_000_000_000).id;
	const published: ServerEvent[] = [];
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const workers = new WorkerRegistry();
	const mediaById = new Map();
	const app: EncoreApp = {
		db,
		// A real state, not null: doJoin consults the queue, because a name stays claimed while its owner
		// still holds a turn.
		state: new AuthoritativeState(),
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		hostKey: new HostKey(db, null),
		rooms,
		activeRoomId,
		presence: new PresenceTracker(),
		plays: new PlayTracker(() => {}),
		jobs,
		attempts,
		playLog: new PlayLog(db),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		crates: new Crates(db),
		searchLog: new SearchLog(db),
		signer: createSigner(),
		checks: new RoomChecks(db),
		settings: new SettingsRepository(db),
		reaper: new JobReaper(jobs),
		workers,
		savedWorkers: new SavedWorkers(db),
		workerHub: new WorkerHub({
			queueEntries: () => [],
			jobs,
			registry: workers,
			mediaById,
			toWorker: () => {},
			broadcast: () => {},
			now: () => 1_700_000_000_000
		}),
		mediaById,
		media: new MediaRepository(db),
		localLibrary: new LocalLibrary(),
		rescanLibrary: async () => {},
		youtube: new YouTubeResolver(async () => []),
		// SEPARATE resolver instance, not an alias of `youtube`: EncoreApp declares two, and a harness that
		// reuses one hides a handler reaching for the wrong search surface.
		ytmusic: new YouTubeResolver(async () => []),
		spotify: new SpotifyResolver(async () => []),
		popularity: createPopularityTracker(),
		mediaStore: new LocalMediaStore(),
		mediaStoreConfig: { kind: 'local' },
		pendingDeletes: new PendingDeletes(() => {}),
		surpriseHolds: new SurpriseHolds(),
		phases: createPhases({
			now: () => 1_700_000_000_000,
			localMinutes: () => 0,
			stage: () => ({ on: false, endsAt: 0 }),
			host: () => null,
			load: () => rooms.phase(activeRoomId),
			save: (patch) => rooms.setPhase(activeRoomId, patch)
		}),
		publish: (e) => published.push(e),
		publishTv: () => {},
		toWorker: () => {},
		now: () => 1_700_000_000_000
	};
	return { app, published, rooms, activeRoomId };
}

test('valid join creates a singer and broadcasts singer:joined', () => {
	const { app, published } = appHarness();
	const { singer } = doJoin(app, { displayName: 'Maya', slot: 3 });
	expect(singer.displayName).toBe('Maya');
	expect(singer.slot).toBe(3);
	// shim: legacy-adapter. The old screens' colour is drawn from the slot.
	expect(singer.color).toBe(legacySlotColor(3));
	expect(app.singers.bySessionToken(singer.sessionToken)?.id).toBe(singer.id);

	expect(published).toHaveLength(1);
	const ev = published[0] as Extract<ServerEvent, { type: 'singer:joined' }>;
	expect(ev.type).toBe('singer:joined');
	expect(ev.singer.id).toBe(singer.id);
});

test('the singer:joined broadcast carries NO session token', () => {
	// The frame reaches every socket in the room, including a cookie-less spectator. The session token IS
	// the whole auth axis, so a token on this wire hands any listener the credential to impersonate the new
	// singer. Serialised exactly as server.ts does — a raw JSON.stringify, no further redaction — so both
	// halves of the strip (the runtime one and the PublicSinger type) are load-bearing here.
	const { app, published } = appHarness();
	const { singer } = doJoin(app, { displayName: 'Dana', slot: 3 });

	// Non-vacuity: a token really was minted, so the exclusion below is not passing because minting stopped.
	expect(singer.sessionToken.length).toBeGreaterThan(20);

	const ev = published[0] as Extract<ServerEvent, { type: 'singer:joined' }>;
	const wire = JSON.stringify(ev);
	expect(wire).not.toContain(singer.sessionToken);
	expect(wire).not.toContain('sessionToken');
	// The public fields still ride the wire: the strip removes only the credential.
	expect(ev.singer.id).toBe(singer.id);
	expect(ev.singer.displayName).toBe('Dana');
	expect((ev.singer as Record<string, unknown>).sessionToken).toBeUndefined();
});

/* A guest who never touched the picker sends NO slot, and the room suggests one at join time (D-27). Guests scan the
   TV together, so every phone read the same room preview: a client-side default gave all four the same colour. */

test('an unusable slot or colour gets the same suggested slot as none, not slot 1', () => {
	// Maya holds slot 1, so falling back to slot 1 would hand Sam her colour.
	for (const bad of [{ slot: 0 }, { slot: 11 }, { slot: 2.5 }, { slot: '3' }, { color: '#nonsense' }]) {
		const { app } = appHarness();
		doJoin(app, { displayName: 'Maya' });
		const untouched = appHarness().app;
		doJoin(untouched, { displayName: 'Maya' });
		const expected = doJoin(untouched, { displayName: 'Sam' }).singer.slot;
		const got = doJoin(app, { displayName: 'Sam', ...(bad as object) }).singer.slot;
		const label = JSON.stringify(bad);
		expect(got, label).toBe(expected);
		expect(got, label).toBe(2);
	}
});

test('four guests who opened the join screen together and never touched the picker get four slots', () => {
	const { app } = appHarness();
	const slots = ['Sim1', 'Sim2', 'Sim3', 'Sim4'].map((n) => doJoin(app, { displayName: n }).singer.slot);
	// The lowest free slot each time, so the first default is slot 1.
	expect(slots).toEqual([1, 2, 3, 4]);
});

test('twenty default joins fill every slot, then the least-used one, the lower on a tie', () => {
	const { app } = appHarness();
	const slots = Array.from({ length: 20 }, (_, k) => doJoin(app, { displayName: `G${k}` }).singer.slot);
	// Ten free slots go first, lowest first; once all are held each is used once, so the next is the lowest again.
	expect(slots).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('a slot the guest picked is kept even when someone already holds it', () => {
	const { app } = appHarness();
	doJoin(app, { displayName: 'Maya', slot: 4 });
	expect(doJoin(app, { displayName: 'Theo', slot: 4 }).singer.slot).toBe(4);
});

test('a legacy hex colour from the old ring is mapped to its slot, even one someone holds (shim)', () => {
	const { app } = appHarness();
	const held = doJoin(app, { displayName: 'Maya', slot: 7 }).singer;
	const { singer } = doJoin(app, { displayName: 'Ada', color: legacySlotColor(7) });
	expect(singer.slot).toBe(7);
	expect(singer.color).toBe(held.color);
	// Any legible hex maps to the nearest slot, the dark one included: there is no hex left to refuse.
	expect(doJoin(app, { displayName: 'Kai', color: '#000000' }).singer.slot).toBe(slotOfLegacyColor('#000000'));
});

test('shorthand hex maps to the same slot as its long form', () => {
	const { app } = appHarness();
	const { singer } = doJoin(app, { displayName: 'Ren', color: '#0AF' });
	expect(singer.slot).toBe(slotOfLegacyColor('#00aaff'));
});

test('a slot beats a colour when a client sends both', () => {
	const { app } = appHarness();
	expect(doJoin(app, { displayName: 'Ren', slot: 9, color: legacySlotColor(2) }).singer.slot).toBe(9);
});

test('blank display name is rejected', () => {
	const { app } = appHarness();
	expect(() => doJoin(app, { displayName: '   ', color: SINGER_COLORS[0] })).toThrow('display name required');
});

// Display-name uniqueness: first come, first served, but only against people still IN THE ROOM. The
// singers table is append-only, so an unqualified unique check claims a name forever and next month's
// guest is rejected by a ghost row from tonight.

test('a name held by someone here is refused', () => {
	const { app } = appHarness();
	const first = doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[0] });
	app.presence.connect(first.singer.id);
	expect(() => doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[1] })).toThrow(NameTakenError);
});

test('the check ignores case and surrounding whitespace', () => {
	const { app } = appHarness();
	app.presence.connect(doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[0] }).singer.id);
	expect(() => doJoin(app, { displayName: '  dana ', color: SINGER_COLORS[1] })).toThrow(NameTakenError);
	expect(() => doJoin(app, { displayName: 'DANA', color: SINGER_COLORS[1] })).toThrow(NameTakenError);
});

test('a name is still held while its owner is AWAY, so nobody takes it while she is in the kitchen', () => {
	const { app } = appHarness();
	const dana = doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[0] }).singer;
	app.presence.connect(dana.id);
	app.presence.disconnect(dana.id, app.now());
	expect(() => doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[1] })).toThrow(NameTakenError);
});

test('a name returns to the pool once its owner has GONE', () => {
	const { app } = appHarness();
	app.settings.setRoom({ presenceGraceMinutes: 0 }, 'main'); // expire on the first sweep after the drain
	const dana = doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[0] }).singer;
	app.presence.connect(dana.id);
	app.presence.disconnect(dana.id, app.now());
	app.presence.evaluate({ now: app.now(), graceMs: 0, hasPendingSongs: () => false });

	// The case unqualified uniqueness breaks forever: the same name, another night.
	const second = doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[1] });
	expect(second.singer.displayName).toBe('Dana');
	expect(second.singer.id).not.toBe(dana.id);
});

test('a rehydrated singer that never reconnected does not block a join', () => {
	// A singer row with no presence record this process (rehydrated after a restart) is `gone` by
	// definition, so the append-only table must not hold their name hostage. Written through the repository
	// directly, bypassing the join-time presence seed.
	const { app } = appHarness();
	const ghost = app.singers.create('Ghost', 1, app.now(), app.activeRoomId);
	expect(app.presence.stateOf(ghost.id, app.now(), 999_999, false)).toBe('gone');
	expect(() => doJoin(app, { displayName: 'Ghost', color: SINGER_COLORS[1] })).not.toThrow();
});

// The /api/join → WebSocket-open gap: doJoin writes the singer row, but if only the WS `open` handler
// registers presence then `stateOf` reads `gone` until that socket lands, and a second phone can claim the
// identical name. doJoin seeds the singer into presence as AWAY at join time to close it.

test('two joins with the SAME name inside the join window collide', () => {
	const { app } = appHarness();
	doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[0] });
	// No presence.connect: the socket has not opened, but the join seed holds the name.
	expect(() => doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[1] })).toThrow(NameTakenError);
});

test('the join seed is AWAY, so the name frees up once the grace sweep expires it', () => {
	// A phone that joined and immediately died must not hold a name all night: the away seed expires
	// through the ordinary sweep, like any dropped socket.
	const { app } = appHarness();
	app.settings.setRoom({ presenceGraceMinutes: 0 }, 'main'); // expire on the first sweep after the drain
	doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[0] });
	app.presence.evaluate({ now: app.now(), graceMs: 0, hasPendingSongs: () => false });
	expect(() => doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[1] })).not.toThrow();
});

test('distinct names are unaffected', () => {
	const { app } = appHarness();
	app.presence.connect(doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[0] }).singer.id);
	expect(() => doJoin(app, { displayName: 'Maya', color: SINGER_COLORS[1] })).not.toThrow();
});

// Room identity: minting, and join-by-code. A room is minted and a phone joins a SPECIFIC one by its code
// (the QR encodes it), and the join returns WHICH room it landed in. Playback, queue and singers are NOT
// yet room-scoped, so the identity is what the join returns and the session carries, not a column on the
// singer.

test("a bare join lands in the core's single active room", () => {
	const { app, activeRoomId } = appHarness();
	const { roomId } = doJoin(app, { displayName: 'Maya', color: SINGER_COLORS[0] });
	expect(roomId).toBe(activeRoomId);
});

// A phone joining WITH a room code joins THAT room's identity, not the default: doJoin resolves the code
// via rooms.byCode and returns that room's id, and the route sets it as the room cookie.
test('joining with a room code lands in THAT room, not the default active one', () => {
	const { app, rooms, activeRoomId } = appHarness();
	// A second, distinct party on the same core.
	const other = rooms.create(1_700_000_000_001);
	expect(other.id).not.toBe(activeRoomId);

	const { roomId } = doJoin(app, { displayName: 'Maya', color: SINGER_COLORS[0], code: other.code });
	expect(roomId).toBe(other.id);
	expect(roomId).not.toBe(activeRoomId);
});

test('the room code is matched case- and whitespace-insensitively', () => {
	// Codes are minted uppercase, so a lowercased and padded copy typed off a TV still joins.
	const { app, rooms } = appHarness();
	const other = rooms.create(1_700_000_000_001);
	const { roomId } = doJoin(app, {
		displayName: 'Sam',
		color: SINGER_COLORS[0],
		code: `  ${other.code.toLowerCase()} `
	});
	expect(roomId).toBe(other.id);
});

test('an unknown room code is refused, never silently routed to the default room', () => {
	const { app } = appHarness();
	expect(() => doJoin(app, { displayName: 'Kai', color: SINGER_COLORS[0], code: 'NOSUCH' })).toThrow(RoomNotFoundError);
});

test('a bad code fails BEFORE a singer is created, leaving no orphaned row or claimed name', () => {
	const { app } = appHarness();
	expect(() => doJoin(app, { displayName: 'Kai', color: SINGER_COLORS[0], code: 'NOSUCH' })).toThrow(RoomNotFoundError);
	// The name is free and no singer exists, so a retry with a bare join succeeds as the same name.
	const { singer } = doJoin(app, { displayName: 'Kai', color: SINGER_COLORS[0] });
	expect(singer.displayName).toBe('Kai');
	expect(app.singers.listPublic(app.activeRoomId)).toHaveLength(1);
});

/** Theo is kept, and his first night holds turns in the queue: the setup for a proven return. */
function keptTheoWithTurns(statuses: QueueEntry['status'][]) {
	const h = appHarness();
	const { person } = h.app.people.create('Theo', 1, 1);
	const first = doJoin(h.app, { displayName: 'Theo', color: SINGER_COLORS[0], personId: person.id }).singer;
	statuses.forEach((status, i) =>
		h.app.state.applyQueueOp({
			op: 'line.add',
			entry: { id: `e${i}`, mediaId: `m${i}`, singerId: first.id, status, rotationSeq: -1, addedAt: i + 1 }
		})
	);
	let synced = 0;
	h.app.syncRoom = () => synced++;
	return { ...h, person, first, synced: () => synced };
}

test("a proven return takes over its own night's queued turns instead of 'That name is taken'", () => {
	const { app, person, first, synced } = keptTheoWithTurns(['queued', 'queued']);
	const { singer } = doJoin(app, { displayName: 'Theo', personId: person.id, rotating: true });
	expect(singer.id).not.toBe(first.id);
	expect(app.state.entries.map((e) => [e.id, e.singerId])).toEqual([
		['e0', singer.id],
		['e1', singer.id]
	]);
	expect(synced()).toBe(1);
});

test("a return that isn't the current token (the grace retry) moves nothing, so a copy can't take the turns", () => {
	const { app, person, first } = keptTheoWithTurns(['queued']);
	expect(() => doJoin(app, { displayName: 'Theo', personId: person.id, rotating: false })).toThrow(NameTakenError);
	expect(app.state.entries[0]!.singerId).toBe(first.id);
});

test('while that night is singing, the return waits as before and nothing moves', () => {
	const { app, person, first } = keptTheoWithTurns(['playing', 'queued']);
	expect(() => doJoin(app, { displayName: 'Theo', personId: person.id, rotating: true })).toThrow(NameTakenError);
	expect(app.state.entries.every((e) => e.singerId === first.id)).toBe(true);
});

test("a guest typing a kept person's name never takes their turns", () => {
	const { app, first } = keptTheoWithTurns(['queued']);
	expect(() => doJoin(app, { displayName: 'Theo' })).toThrow(NameTakenError);
	expect(app.state.entries[0]!.singerId).toBe(first.id);
});

test("someone else holding the name still refuses a proven return, and nobody's turns move", () => {
	const { app, person } = keptTheoWithTurns([]);
	const other = doJoin(app, { displayName: 'Dana', color: SINGER_COLORS[1] }).singer;
	app.state.applyQueueOp({
		op: 'line.add',
		entry: { id: 'd0', mediaId: 'md', singerId: other.id, status: 'queued', rotationSeq: -1, addedAt: 9 }
	});
	expect(() => doJoin(app, { displayName: 'Dana', personId: person.id, rotating: true })).toThrow(NameTakenError);
	expect(app.state.entries[0]!.singerId).toBe(other.id);
});
