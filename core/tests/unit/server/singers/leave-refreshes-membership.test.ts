// An explicit leave must not leave the leaver in the snapshot every `queue:sync` is built from.
//
// `doLeave` called `app.presence.forget(singerId)` and nothing else, while server.ts serves its per-socket
// `listOnline`/`listAway` from a module-level `membership` CACHE refreshed only on socket edges, on a
// line cmd and on the 20s sweep. Forgetting the record does not refresh that cache, and the leaver's
// own socket closing cannot either (`presence.disconnect` is a no-op for a deleted record). So the next
// hello reply — a TV reload or its 15s heartbeat — re-advertised the departed singer, and the television
// rendered `lobby` with a chip naming someone who went home.
//
// The behavioural half below wires the cache EXACTLY as server.ts does (one local `membership`, recomputed
// from `app.presence.evaluate`, read through `syncEvent`'s `listOnline`/`listAway`) rather than asserting on
// `presence.online()` — the live map was always correct, and a test reading it would be green on the broken
// tree. What was wrong is the cache, so the cache is what this asserts.
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { doJoin } from '$lib/server/singers/join';
import { doLeave } from '$lib/server/singers/leave';
import { SingerRepository } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { graceMsOf, EMPTY_SONG_PROFILE } from '$lib/contract';
import type { ServerEvent, Media, QueueEntry } from '$lib/contract';
import { LocalLibrary } from '$lib/server/media/local';
import { YouTubeResolver } from '$lib/server/media/youtube';
import { SpotifyResolver } from '$lib/server/media/spotify-resolver';
import { createPopularityTracker } from '$lib/server/media/popularity';
import { MediaRepository } from '$lib/server/media/repository';
import { JobRepository } from '$lib/server/jobs/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { JobReaper } from '$lib/server/jobs/reaper';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { LocalMediaStore } from '$lib/server/media/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { PlayTracker } from '$lib/server/media/plays';
import { syncEvent } from '$lib/server/realtime/hub';
import type { HubApp } from '$lib/server/app-wiring';
import type { SingersRoomDeps } from '$lib/server/singers/deps';

type App = SingersRoomDeps & HubApp;
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { serverHub } from '$lib/server/app-wiring';

const NOW = 1_700_000_000_000;

/** Finished, so an entry pointing at it is a real queued song rather than a processing placeholder. */
const readyMedia = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

/**
 * An app PLUS server.ts's membership cache and the hello reply built from it. `wireRefresh: false` is the
 * shape every other unit harness has — no hook assigned at all — which is the case the optional field and
 * the `?.()` exist for.
 */
function serverLikeHarness(opts: { wireRefresh: boolean }) {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const activeRoomId = rooms.ensureActive(NOW).id;
	const published: ServerEvent[] = [];
	const jobs = new JobRepository(db);
	const workers = new WorkerRegistry();
	const mediaById = new Map<string, Media>();
	const app: App = {
		db,
		state: new AuthoritativeState(),
		singers: new SingerRepository(db),
		rooms,
		activeRoomId,
		presence: new PresenceTracker(),
		nights: { closedAt: () => null },
		plays: new PlayTracker(() => {}),
		jobs,
		settings: new SettingsRepository(db),
		reaper: new JobReaper(jobs),
		workers,
		workerHub: new WorkerHub({
			queueEntries: () => [],
			jobs,
			registry: workers,
			mediaById,
			toWorker: () => {},
			broadcast: () => {},
			now: () => NOW
		}),
		mediaById,
		restoringMedia: () => false,
		media: new MediaRepository(db),
		localLibrary: new LocalLibrary(),
		youtube: new YouTubeResolver(async () => []),
		spotify: new SpotifyResolver(async () => []),
		popularity: createPopularityTracker(),
		mediaStore: new LocalMediaStore(),
		mediaStoreConfig: { kind: 'local' },
		publish: (e: ServerEvent) => published.push(e),
		toWorker: () => {},
		serverHub: (actor?: string) => serverHub(app as unknown as App, actor),
		outbox: quietOutbox(),
		now: () => NOW
	} as unknown as App;

	// server.ts's cache and its refresher, transcribed: the same `evaluate` call, the same `hasPendingSongs`,
	// the same silence when nothing moved.
	let membership = { here: [] as string[], away: [] as string[] };
	const hasPendingSongs = (singerId: string) =>
		app.state.entries.some((e) => e.singerId === singerId && (e.status === 'queued' || e.status === 'playing'));
	let refreshes = 0;
	function refreshMembership(): void {
		refreshes++;
		const next = app.presence.evaluate({
			now: app.now(),
			graceMs: graceMsOf(app.settings.getRoom(app.activeRoomId).presenceGraceMinutes),
			hasPendingSongs
		});
		const same = next.here.join() === membership.here.join() && next.away.join() === membership.away.join();
		membership = { here: next.here, away: next.away };
		if (!same) published.push({ type: 'singer:presence', online: next.here, away: next.away } satisfies ServerEvent);
	}
	if (opts.wireRefresh) app.outbox.refreshMembership = refreshMembership;

	/** What a `hello` would be answered with — the payload the TV adopts wholesale. */
	const helloReply = () =>
		syncEvent(app.state, {
			mediaById,
			listSingers: () => app.singers.listPublic(app.activeRoomId),
			listOnline: () => membership.here,
			listAway: () => membership.away,
			getSettings: () => app.settings.getEffective(app.activeRoomId)
		});

	const seed = (id: string, mediaId: string, singerId: string) => {
		mediaById.set(mediaId, readyMedia(mediaId));
		app.state.applyQueueOp({
			op: 'line.add',
			entry: { id, mediaId, singerId, status: 'queued', rotationSeq: -1, addedAt: 1 } as QueueEntry
		});
	};

	return { app, published, helloReply, refreshMembership, seed, refreshCount: () => refreshes };
}

test('after an explicit leave, the hello reply no longer advertises the leaver as online', () => {
	const { app, published, helloReply, refreshMembership, seed } = serverLikeHarness({ wireRefresh: true });
	const dana = doJoin(app, { displayName: 'Dana', slot: 1 }).singer;
	const maya = doJoin(app, { displayName: 'Maya', slot: 2 }).singer;
	// Two phones with live sockets, each refreshing on the 0→1 edge as server.ts's `open` does.
	app.presence.connect(dana.id);
	refreshMembership();
	app.presence.connect(maya.id);
	refreshMembership();
	seed('q-dana', 'm-dana', dana.id);

	// BEFORE: both are in the snapshot the TV reads, so tvScreen's inRoomCount is 2 and it renders lobby.
	expect(helloReply().online).toEqual([dana.id, maya.id]);

	const before = published.length;
	doLeave(app, dana.id);

	// AFTER: the one that matters. Dana is gone from the CACHED snapshot, not merely from the live map.
	expect(helloReply().online).toEqual([maya.id]);
	expect(helloReply().online).not.toContain(dana.id);
	expect(helloReply().away).toEqual([]);

	// The `singer:presence` edge goes out at leave time rather than up to 20s later, which is what tells an
	// already-connected TV without waiting for its next heartbeat. Clients handle it already — no new event.
	const presence = published
		.slice(before)
		.filter((e) => e.type === 'singer:presence')
		.at(-1) as Extract<ServerEvent, { type: 'singer:presence' }> | undefined;
	expect(presence).toBeDefined();
	expect(presence!.online).toEqual([maya.id]);
	expect(presence!.away).toEqual([]);
});

test('the last guest leaving empties the roster, so the TV has nothing to keep it off the attract screen', () => {
	// The reported symptom: a one-guest room where the TV abandons attract and names the departed guest.
	// `inRoomCount = online.length + away.length`, so BOTH lists have to be empty.
	const { app, helloReply, refreshMembership } = serverLikeHarness({ wireRefresh: true });
	const solo = doJoin(app, { displayName: 'Solo', slot: 1 }).singer;
	app.presence.connect(solo.id);
	refreshMembership();
	expect(helloReply().online!.length + helloReply().away!.length).toBe(1);

	doLeave(app, solo.id);
	expect(helloReply().online).toEqual([]);
	expect(helloReply().away).toEqual([]);
	expect(helloReply().online!.length + helloReply().away!.length).toBe(0);
});

test('a leave only refreshes once, and a singer still holding a socket is untouched', () => {
	// Guards the obvious over-correction: refreshing per removed entry, or forgetting someone else.
	const { app, helloReply, refreshMembership, seed, refreshCount } = serverLikeHarness({ wireRefresh: true });
	const dana = doJoin(app, { displayName: 'Dana', slot: 1 }).singer;
	const maya = doJoin(app, { displayName: 'Maya', slot: 2 }).singer;
	app.presence.connect(dana.id);
	app.presence.connect(maya.id);
	refreshMembership();
	seed('q-dana-1', 'm-d1', dana.id);
	seed('q-dana-2', 'm-d2', dana.id);
	seed('q-maya', 'm-m', maya.id);

	const before = refreshCount();
	const res = doLeave(app, dana.id);
	expect(res.removed).toEqual(['q-dana-1', 'q-dana-2']);
	expect(refreshCount() - before).toBe(1);
	expect(helloReply().online).toEqual([maya.id]);
	// Maya keeps her socket AND her song: the leave is about one singer.
	expect(app.presence.sockets(maya.id)).toBe(1);
	expect(app.state.entries.map((e) => e.id)).toEqual(['q-maya']);
});

test('doLeave still works with no room channel behind the outbox', () => {
	// Every other harness, and any embedder that is not server.ts, hands doLeave the quiet outbox. Its refresh must
	// be a no-op, never a crash on the leave path.
	const { app, helloReply, seed } = serverLikeHarness({ wireRefresh: false });
	const dana = doJoin(app, { displayName: 'Dana', slot: 1 }).singer;
	app.presence.connect(dana.id);
	seed('q-dana', 'm-dana', dana.id);

	const res = doLeave(app, dana.id);
	expect(res.removed).toEqual(['q-dana']);
	// The live map is still corrected by `forget` — it is only the never-refreshed cache that lags, which
	// here was never populated at all.
	expect(app.presence.online()).toEqual([]);
	expect(helloReply().online).toEqual([]);
});
