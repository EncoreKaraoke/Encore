// Regression for the stale Up-next defect on the LEAVE seam.
//
// An explicit leave un-queues a singer's queued songs (doLeave → one line change per remove). That
// changes who plays next — a leaving singer's queued pick may be the advertised upNext, or removing it
// promotes another singer's entry. But doLeave published only the line change, never nowplaying:changed,
// so the TV's Up next kept naming a song that just left the room.
//
// This is the same shape the Up-next fix closed on the socket's line-op seam — "transitions handled where
// steady state was": the invariant "advertised next == true next" held across the
// playback transitions and across none of the queue transitions. doLeave now calls emitNowPlaying after
// its removals (guarded on doomed.length > 0). Base-RED: on base doLeave emits no nowplaying:changed, so
// the assertion below finds none.
//
// The expected next is HARD-CODED ('q-stay'), never re-derived with upNextAfter — the re-derivation trap.
import { test, expect } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { serverHub } from '$lib/server/app-wiring';
import { migratedDb } from '$lib/server/db/test-db';
import { doJoin } from '$lib/server/singers/join';
import { doLeave } from '$lib/server/singers/leave';
import { SingerRepository } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { type ServerEvent, type Media, type QueueEntry } from '$lib/contract';
import { EMPTY_SONG_PROFILE } from '$lib/contract';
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
import type { HubApp } from '$lib/server/app-wiring';
import type { SingersRoomDeps } from '$lib/server/singers/deps';

type App = SingersRoomDeps & HubApp;

const NOW = 1_700_000_000_000;

/** A finished (singable) media, so upNextAfter will actually name an entry pointing at it. */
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

function appHarness(): { app: App; published: ServerEvent[]; mediaById: Map<string, Media> } {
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
	return { app, published, mediaById };
}

function seed(app: App, mediaById: Map<string, Media>, id: string, mediaId: string, singerId: string) {
	mediaById.set(mediaId, readyMedia(mediaId));
	app.state.applyQueueOp({
		op: 'line.add',
		entry: { id, mediaId, singerId, status: 'queued', rotationSeq: -1, addedAt: 1 } as QueueEntry
	});
}

test('leaving re-broadcasts the true next when a departing singer had the advertised next', () => {
	const { app, published, mediaById } = appHarness();
	const dana = doJoin(app, { displayName: 'Dana', slot: 1 }).singer;
	const maya = doJoin(app, { displayName: 'Maya', slot: 2 }).singer;
	app.presence.connect(dana.id);
	app.presence.connect(maya.id);

	// A song is playing; Dana's queued pick is the advertised next; Maya's is behind it.
	seed(app, mediaById, 'p', 'm-p', maya.id);
	seed(app, mediaById, 'q-dana', 'm-dana', dana.id);
	seed(app, mediaById, 'q-stay', 'm-stay', maya.id);
	app.state.applyQueueOp({ op: 'status', id: 'p', status: 'playing' });
	app.state.setPlayback({ currentEntryId: 'p', isPlaying: true });

	const before = published.length;
	const res = doLeave(app, dana.id);
	// Dana's queued song was removed; the playing entry is untouched (kept on purpose).
	expect(res.removed).toContain('q-dana');
	expect(app.state.playback.currentEntryId).toBe('p');

	const np = published
		.slice(before)
		.filter((e) => e.type === 'nowplaying:changed')
		.at(-1) as Extract<ServerEvent, { type: 'nowplaying:changed' }> | undefined;
	// The leave re-broadcast the advertised next, and it is Maya's remaining song (HARD-CODED),
	// never the departed Dana's.
	expect(np).toBeDefined();
	expect(np!.current?.id).toBe('p');
	expect(np!.upNext?.id).toBe('q-stay');
	expect(np!.upNext?.id).not.toBe('q-dana');
});

test("#3909: the leave's re-broadcast runs on the room's hub, so an invite it ends tells the inviter", () => {
	const { app, mediaById } = appHarness();
	const told: { to: string; frame: unknown }[] = [];
	app.outbox.toSinger = (to, frame) => void told.push({ to, frame });
	const dana = doJoin(app, { displayName: 'Dana', slot: 1 }).singer;
	const maya = doJoin(app, { displayName: 'Maya', slot: 2 }).singer;
	const bo = doJoin(app, { displayName: 'Bo', slot: 3 }).singer;
	seed(app, mediaById, 'q-dana', 'm-dana', dana.id);
	seed(app, mediaById, 'q-maya', 'm-maya', maya.id);
	// Maya asked Bo to sing with her; the ask ran out a minute ago (app clock), and nothing has swept since.
	const expiresAt = new Date(NOW - 60_000).toISOString();
	app.state.applyQueueOp({ op: 'duet.invite', id: 'q-maya', to: bo.id, expiresAt });
	expect(app.state.entries.find((e) => e.id === 'q-maya')?.duet?.state).toBe('invited');

	doLeave(app, dana.id);
	expect(app.state.entries.find((e) => e.id === 'q-maya')?.duet?.state).not.toBe('invited');
	expect(told).toContainEqual({
		to: maya.id,
		frame: {
			t: 'event',
			e: { kind: 'notice', notice: expect.objectContaining({ key: 'notice.duetDeclined', by: { singerId: bo.id } }) }
		}
	});
});

test('a leave that removes nothing does not broadcast a spurious nowplaying', () => {
	// The emit is guarded on doomed.length > 0: a singer with no queued songs leaving changes no
	// ordering, so no nowplaying:changed should go out. Prevents the guard from degrading into an
	// unconditional re-emit on every leave.
	const { app, published, mediaById } = appHarness();
	const dana = doJoin(app, { displayName: 'Dana', slot: 1 }).singer;
	const maya = doJoin(app, { displayName: 'Maya', slot: 2 }).singer;
	app.presence.connect(dana.id);
	app.presence.connect(maya.id);
	// Only Maya has a queued song; Dana has none.
	seed(app, mediaById, 'q-maya', 'm-maya', maya.id);

	const before = published.length;
	const res = doLeave(app, dana.id);
	expect(res.removed).toEqual([]);
	const nps = published.slice(before).filter((e) => e.type === 'nowplaying:changed');
	expect(nps.length).toBe(0);
});
