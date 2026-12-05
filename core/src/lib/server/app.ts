// The seam between SvelteKit routes and the WS hub, which share ONE Bun process, so this module-level instance is deliberately the single source of truth. See docs/SERVER.md#authority-and-the-hub.

import { AuthoritativeState } from './state/store';
import { SingerRepository } from './singers/repository';
import { PeopleRepository } from './people/repository';
import { settleMerges } from './people/admin';
import { dailyPersonPrune, pruneIdlePeople } from './people/keep';
import { warmDummyHash } from './people/accounts';
import { HostKey } from './host-key';
import { roomGate } from './rooms/room-gate';
import { RoomRepository } from './rooms/repository';
import { PresenceTracker } from './realtime/presence';
import { PlayTracker, bumpPlay } from './media/plays';
import { openDb, defaultDbPath, dataDir, type DB } from './db/index';
import { runMigrations, hydrate } from './db/migrate';
import { entryOfRow, sqlitePersistence } from './state/persistence';
import { SettingsRepository } from './state/settings-repository';
import { BanList } from './banned';
import { TvExtras } from './tv-extras';
import { LocalLibrary, rememberedProbe, scanLibrary } from './media/local';
import { ffmpegMediaProbe } from './media/duration';
import { YouTubeResolver } from './media/youtube';
import { innerTubeMusicSearch } from './media/ytmusic';
import { SpotifyResolver } from './media/spotify-resolver';
import { spotifySearch } from './media/spotify';
import { ytDlpSearch } from './media/ytdlp';
import { MediaRepository, hydrateMediaCatalog } from './media/repository';
import { migrateStorageLayout } from './media/migrate-layout';
import {
	retentionCapBytes,
	planRecompress,
	recompressLegacyStems,
	ffmpegTranscoder,
	planEviction,
	evictionCandidates,
	evictUnlessKept,
	derivedBytesOfAll,
	editRefsByMedia,
	staleStemsOnDisk,
	transcodeDiagnostics
} from './media/retention';
import { needsLyricsBackfill, BACKFILL_PRIORITY } from './jobs/backfill';
import { backfillVocalsRefs } from './media/vocals-backfill';
import { ffmpegLoudnessProbe, isDigitalSilence } from './media/loudness';
import { safeMediaPath } from './media/local-files';
import { guideMixKey, mediaRoot } from './media/paths';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { markLyricsQueued, reportTerminalFailure } from './jobs/process';
import { reconcileStrandedGates } from './jobs/gate-reconcile';
import { deadTurns, DeadTurnWatch, type DeadTurn } from './jobs/dead-turns';
import { cancelJobsForMedia } from './jobs/cancel';
import { reprioritizeProcessForMedia } from './jobs/reprioritize-process';
import { prepareTurn } from './jobs/start-process';
import {
	readSidecarInOrder,
	updateSidecar,
	sidecarFromMedia,
	rebuildIndexFromMeta,
	backfillSidecars,
	sweepSidecarTemps,
	canonicalsOf,
	readAllSidecars
} from './media/sidecar';
import { media as mediaTable } from './db/schema';
import { eq } from 'drizzle-orm';
import { createPopularityTracker, type PopularityTracker } from './media/popularity';
import { JobRepository } from './jobs/repository';
import { ATTEMPT_PRUNE_EVERY_MS, ATTEMPT_RETENTION_MS, AttemptLedger } from './jobs/attempts';
import { PlayLog } from './media/play-log';
import { NightLog } from './nights/repository';
import { Playlists } from './playlists/repository';
import { Crates } from './crates/repository';
import { SearchLog } from './songs/search-log';
import { LyricsReports } from './songs/lyrics-reports';
import { createSigner, type Signer } from './signed-token';
import { RoomChecks } from './checks/service';
import { SavedWorkers } from './jobs/saved-workers';
import { liveConfigFor } from './jobs/model-settings';
import { dailyNightSweep, recordTurn, sweepGuestNights, upForGrabsFor } from './nights/service';
import { onStaged, partyStarted, settleEndAfter, stageHeld } from './nights/night-end';
import { grabsSource, offerable, queueIdle } from './media/up-for-grabs';
import { SurpriseHolds } from './realtime/surprise';
import { createPhases, minutesIn, phaseZone, roomPhoneZone, type PhaseStep, type Phases } from './realtime/phases';
import type { PersonRef } from '../contract/roles';

/** The song on stage (paused counts) and when it ends at today's position, for D-22's never-mid-song rule. */
function stageNow(app: EncoreApp): { on: boolean; endsAt: number } {
	const { currentEntryId, positionSec } = app.state.playback;
	const entry = currentEntryId ? app.state.entries.find((e) => e.id === currentEntryId) : undefined;
	if (!entry) return { on: false, endsAt: app.now() };
	const left = Math.max(0, (app.mediaById.get(entry.mediaId)?.durationSec ?? 0) - positionSec);
	return { on: true, endsAt: app.now() + left * 1000 };
}
import type { ScreensControl } from './rooms/tv-screens';
import { JobReaper } from './jobs/reaper';
import { WorkerRegistry } from './jobs/registry';
import { WorkerHub } from './jobs/worker-hub';
import { clearLeftoverTests } from './jobs/worker-test';
import { runBootMaintenance, type BootTask } from './boot-maintenance';
import { publishQueue, reconcileOnReady } from './realtime/player';
import { orderingOf, syncEvent, type HubDeps, type Publish } from './realtime/hub';
import { resolveMediaStoreConfig, LocalMediaStore, type MediaStore, type MediaStoreConfig } from './media/store';
import { ObjectMediaStore, bunS3Client } from './media/object-store';
import { PendingDeletes, finishDelete } from './media/library-manage';
import { serialScan, watchLibrary } from './media/library-watch';
import { deleteMediaEntirely, type DeleteMediaResult } from './media/delete';
import { mergeSongs, moveHistory } from './media/same-song';
import { slicer } from './slice';
import { nextPlayable } from './rotation';
import { type ServerEvent, type Media, type WorkerCommand, type QueueEntry, type UpForGrabsSong } from '../contract';
import type { RoomNotice, ServerFrame } from '../contract/socket';
import type { TvSnapshot } from '../contract/state';
import type { FixtureTv } from './fixture-tv';

export interface EncoreApp {
	db: DB;
	state: AuthoritativeState;
	singers: SingerRepository;
	people: PeopleRepository;
	hostKey: HostKey;
	rooms: RoomRepository;
	/** Where a bare `/join` lands, and the room the TV QR advertises; an explicit code resolves via {@link rooms}. */
	activeRoomId: string;
	presence: PresenceTracker;
	/** Retention's LRU recency signal. Wire `app.plays.onNowPlaying` at EVERY HubDeps.onNowPlaying site. */
	plays: PlayTracker;
	jobs: JobRepository;
	attempts: AttemptLedger;
	/** One row per performance — the time axis a play COUNTER cannot provide. */
	playLog: PlayLog;
	/** Each singer's own turns, for their recap; never served to anyone else. */
	nights: NightLog;
	/** Each singer's or kept person's playlists (D-08); read only by their owner. */
	playlists: Playlists;
	/** The box's crates (D-09), per room; they outlast a night. */
	crates: Crates;
	/** Settled song searches, for the search door's chips (D-36). */
	searchLog: SearchLog;
	/** The one signer for short-lived tokens (playlist restore, line undo). Its key never leaves this process. */
	signer: Signer;
	/** The served room's setup checks (D-13), kept built for every snapshot. */
	checks: RoomChecks;
	settings: SettingsRepository;
	/** D-49: the built-in ban, the admin's bans and the headline pool (`banned.ts`). OPTIONAL: an app a test builds by
	 *  hand has none, which reads as nothing banned; `createApp` always sets it. */
	bans?: BanList;
	/** D-48: the box's TV extras and each screen's auto-offs (`tv-extras.ts`). OPTIONAL as `bans`. */
	tvExtras?: TvExtras;
	reaper: JobReaper;
	workers: WorkerRegistry;
	/** Every worker that has said hello (D-15 B1), online or not. */
	savedWorkers: SavedWorkers;
	workerHub: WorkerHub;
	mediaById: Map<string, Media>;
	/** Durable media catalog: write-behind store behind `mediaById` + the saved-karaoke library. */
	media: MediaRepository;
	localLibrary: LocalLibrary;
	/** Scan the library folder again (`media/library-watch.ts`); resolves once the index is fresh. */
	rescanLibrary: () => Promise<void>;
	youtube: YouTubeResolver;
	/** YouTube MUSIC search (InnerTube `songs` filter): real artist/album rows, same video identity. */
	ytmusic: YouTubeResolver;
	/** Spotify SEARCH / metadata source (annotator only; no acquisition). No-op when creds unset. */
	spotify: SpotifyResolver;
	popularity: PopularityTracker;
	mediaStore: MediaStore; // local volume (default) or object-store (S3/MinIO)
	mediaStoreConfig: MediaStoreConfig; // the resolved config sent to remote workers in worker:welcome
	/** Library deletes waiting out their Undo window. */
	pendingDeletes: PendingDeletes;
	/** Surprise songs being made before their turn lands (#1463, `realtime/surprise.ts`). */
	surpriseHolds: SurpriseHolds;
	/** Night phases (D-22, `realtime/phases.ts`); `ws/room.ts` ticks it and broadcasts what it changes. */
	phases: Phases;
	/** The IANA zone the latest phone reported on its socket (`?tz=`, server.ts); the phase clock's zone when `TZ` is
	 *  unset (#2346). OPTIONAL: null until a phone says. */
	phoneZone?: string | null;
	/** Each joined phone's last reported zone, by singer, so the host's phone wins (`roomPhoneZone`). OPTIONAL as above. */
	phoneZones?: Map<string, string>;
	publish: (e: ServerEvent) => void; // room broadcast; replaced by server.ts at boot
	/** The room's TVs only (`roomTvTopic`); replaced by server.ts at boot. */
	publishTv: (e: ServerEvent) => void;
	/** Replaced by server.ts with the real socket map. */
	toWorker: (workerId: string, cmd: WorkerCommand) => void;
	/** Re-derives the membership snapshot the per-socket replies server.ts builds are made from — the
	 *  hello reply's `queue:sync`, via its per-frame `listOnline`/`listAway` — and re-broadcasts
	 *  `singer:presence`. NOT every `queue:sync`: the `onMediaReady` broadcast below builds its own from
	 *  `app.presence.online()`, the live map, with `away` omitted. Assigned by server.ts, which
	 *  OWNS that cache; call it after anything that changes who is in the room outside a socket edge.
	 *  OPTIONAL rather than no-op-by-default like {@link toWorker}, because the unit harnesses build their
	 *  app with `as unknown as EncoreApp` and a required field would be absent at runtime anyway — so every
	 *  caller must use `?.()` and get a real no-op instead of a crash. */
	refreshMembership?: () => void;
	/** Unbinds and closes every socket of a singer who left (src/lib/server/realtime/singer-sockets.ts). Assigned
	 *  by server.ts, which owns the sockets; OPTIONAL for the same reason as {@link refreshMembership}. */
	releaseSinger?: (singerId: string) => void;
	/** A D-01 frame to one singer's phones only (a host invite, D-02). Assigned by server.ts; OPTIONAL as above. */
	toSinger?: (singerId: string, frame: ServerFrame) => void;
	/** `room.removed-you {by}` to a removed singer's phones, at once and ahead of the removal's own deltas (D-24).
	 *  Assigned by server.ts; OPTIONAL as above. */
	removedYou?: (singerId: string, by: PersonRef) => void;
	/** Delete me mid-song: the song on now's cheers stop naming these person keys at once (D-06,
	 *  `realtime/cheers.ts`). Assigned by server.ts, which owns the tally; OPTIONAL as above. */
	forgetCheerer?: (keys: string[]) => void;
	/** D-42: bumped by every crate change, sent as `room.cratesRev` so an open crate editor refetches. In memory: a
	 *  restart starts again at 0, and a phone refetches on its new snapshot anyway. */
	cratesRev?: number;
	/** D-37: does one of these singers have a phone that shows Start (its `hello` said so)? Assigned by server.ts,
	 *  which owns the sockets; OPTIONAL as above, and absent reads as no, so a song starts as it always has. */
	showsStart?: (singerIds: string[]) => boolean;
	/** TV-41: the `/tv` page's first paint, the `TvSnapshot` this screen's socket would be sent, with its epoch and
	 *  rev so the socket's own snapshot replaces it only when newer. Assigned by server.ts; OPTIONAL as above. */
	tvPageSnapshot?: (q: { tvId?: string; joinOrigin: string; fixture?: FixtureTv }) => {
		epoch: string;
		rev: number;
		tv: TvSnapshot;
	};
	/** D-32: a fixture room to every socket of the served room, each as its channel reads it (a TV its `TvSnapshot`).
	 *  Assigned by server.ts; OPTIONAL as above. */
	publishFixture?: (f: FixtureTv) => void;
	/** D-21: ask the TV for a between-songs card (T-10 a newly featured crate, T-11 "Show the night"); it shows once
	 *  the stage is clear, for its `TvTimings` hold. Call `roomChanged` after. Assigned by server.ts; OPTIONAL as above. */
	tvHold?: (card: { kind: 'featured' | 'so-far' }) => void;
	/** The night closed: drop every card on show or waiting. Assigned by server.ts; OPTIONAL as above. */
	tvHoldsClear?: () => void;
	/** The room changed in a way only the D-01 wire carries (the opt-in host, D-02): send the deltas once, then each
	 *  notice. Assigned by server.ts; OPTIONAL for the same reason as {@link refreshMembership}. */
	roomChanged?: (...notices: RoomNotice[]) => void;
	/** D-11: the song on stage couldn't play; the TV's `fail.tv` band names its singer (T-06). Assigned by server.ts;
	 *  OPTIONAL as above. */
	songFailed?: (singer: PersonRef) => void;
	/** A night-phase step (D-22) out: its deltas, `notice.phase` when `by` switched it, the prompt to its one person.
	 *  Assigned by server.ts; OPTIONAL as above. */
	phaseChanged?: (step: PhaseStep, by?: PersonRef) => void;
	/** A room-wide `queue:sync`, so every screen re-reads a song row a route just changed. OPTIONAL as above. */
	syncRoom?: () => void;
	/** Up for grabs for the TV lobby (`media/up-for-grabs.ts`); `emptied` picks afresh. OPTIONAL as above. */
	upForGrabs?: (emptied?: boolean) => UpForGrabsSong[] | undefined;
	/** The served room's screens, for the host's Screens page. Assigned by server.ts, which owns the TV sockets;
	 *  OPTIONAL for the same reason as {@link refreshMembership}. */
	screens?: ScreensControl;
	now: () => number;
}

/** Object-store is LAZY: the S3 client is constructed only once MEDIA_STORE=object resolves to a usable bucket. */
function buildMediaStore(): { store: MediaStore; config: MediaStoreConfig } {
	const config = resolveMediaStoreConfig(process.env);
	if (config.kind === 'object') {
		return { store: new ObjectMediaStore(bunS3Client(config), config), config };
	}
	return { store: new LocalMediaStore(), config };
}

/** Test-only (#1490): with ENCORE_TEST_BROWSE_SYNC_HOLD set, the browse sync waits after its read until that file
 * appears in DATA_DIR, so a probe can land renames mid-pass on any runner. It lets go on its own after
 * BROWSE_SYNC_HOLD_MS, so a core that never gets the file still runs its later boot tasks. */
const BROWSE_SYNC_HOLD_MS = 60_000;
async function browseSyncTestHold(): Promise<void> {
	const name = process.env.ENCORE_TEST_BROWSE_SYNC_HOLD;
	if (!name) return;
	console.log('[core] browse index sync held for a test');
	const until = Date.now() + BROWSE_SYNC_HOLD_MS;
	while (!existsSync(join(dataDir(), name))) {
		if (Date.now() >= until) {
			console.warn(`[core] browse index sync hold timed out after ${BROWSE_SYNC_HOLD_MS / 1000} s, going on`);
			return;
		}
		await new Promise((r) => setTimeout(r, 20));
	}
}

// SvelteKit's prod bundle is a SEPARATE module graph from server.ts's, so a module-level `let _app` gives each its own instance (split-brain state). globalThis is what guarantees ONE across both.
const APP_KEY = Symbol.for('encore.app');
type GlobalWithApp = typeof globalThis & { [APP_KEY]?: EncoreApp };

/** Idempotent — repeated calls return the same instance. */
export function getApp(): EncoreApp {
	const g = globalThis as GlobalWithApp;
	if (g[APP_KEY]) return g[APP_KEY];

	// File-backed by default, so singers/queue/playback survive a restart. ENCORE_EPHEMERAL=1 forces :memory:.
	const dbPath = process.env.ENCORE_EPHEMERAL === '1' ? ':memory:' : defaultDbPath();
	const { db } = openDb(dbPath);
	runMigrations(db);

	// BEFORE anything reads the catalog, and idempotent. WRAPPED because storage housekeeping must never stop the server booting: a box that will not start over an untidy directory is worse than the old layout.
	try {
		const layout = migrateStorageLayout((mediaId, fields) => {
			const sets: Partial<Record<'instrumentalRef' | 'lyricsRef', string>> = {};
			if (fields.instrumentalRef) sets.instrumentalRef = fields.instrumentalRef;
			if (fields.lyricsRef) sets.lyricsRef = fields.lyricsRef;
			if (Object.keys(sets).length) db.update(mediaTable).set(sets).where(eq(mediaTable.id, mediaId)).run();
		});
		if (!layout.alreadyMigrated && (layout.moved > 0 || layout.failed > 0)) {
			console.log(
				`[core] storage layout: ${layout.moved} files (${(layout.bytesMoved / 1e6).toFixed(1)} MB) moved, ` +
					`${layout.refsRewritten} media refs rewritten, ${layout.pruned} legacy dirs pruned` +
					(layout.copiedInPlace ? `, ${layout.copiedInPlace} copied (source not removable)` : '') +
					(layout.skipped ? `, ${layout.skipped} skipped` : '') +
					(layout.failed ? `, ${layout.failed} FAILED` : '')
			);
			for (const f of layout.failures.slice(0, 5))
				console.warn(`[core] storage layout could not move ${f.from}: ${f.reason}`);
		}
	} catch (err) {
		console.warn(`[core] storage layout migration skipped: ${(err as Error).message} — running on the existing layout`);
	}

	// Settings BEFORE authoritative state: state's ordering reads settings live via a getter, since the room can change algorithm mid-party.
	const settings = new SettingsRepository(db);
	const singers = new SingerRepository(db);
	singers.hashLegacyTokens();
	const hostKey = new HostKey(db, process.env.ENCORE_ADMIN_TOKEN);
	hostKey.pruneExpired(Date.now());
	const rooms = new RoomRepository(db);
	// Minted on first boot, reused after — gives the QR a code and a bare `/join` a room.
	const activeRoomId = rooms.ensureActive(Date.now()).id;
	const state = new AuthoritativeState(sqlitePersistence(db, activeRoomId), 250, () =>
		orderingOf({
			getSettings: () => settings.getEffective(activeRoomId),
			listSingers: () => singers.listPublic(activeRoomId)
		})
	);
	const { entries, playback } = hydrate(db, activeRoomId);
	state.hydrate(entries.map(entryOfRow), playback);

	// Jobs' historical half: `jobs` overwrites one row in place, so every past duration would otherwise be lost.
	const attempts = new AttemptLedger(db);
	const playLog = new PlayLog(db);
	const playlists = new Playlists(db);
	const crates = new Crates(db);
	const jobs = new JobRepository(db, attempts);
	// First boot ONLY: writing it every boot would stomp whatever the room later chose on the phone.
	const introEnv = process.env.ENCORE_SONG_INTRO_MS ?? process.env.INTERSTITIAL_MS;
	if (introEnv !== undefined && !settings.hasRoom(activeRoomId)) {
		const ms = Math.max(0, Number(introEnv));
		settings.setRoom(
			Number.isFinite(ms) && ms === 0 ? { songIntroEnabled: false } : { songIntroEnabled: true, songIntroMs: ms },
			activeRoomId
		);
	}
	const workers = new WorkerRegistry();
	const savedWorkers = new SavedWorkers(db);
	// A Forget whose 10 s timer a restart cut short is final (D-46).
	savedWorkers.purge(Date.now());
	const mediaById = new Map<string, Media>();
	const { store: mediaStore, config: mediaStoreConfig } = buildMediaStore();

	// BEFORE anything reads it, or a restart forgets every song title and re-processes songs whose stems are already on disk. The DB only INDEXES the sidecars, so losing the SQLite file costs a rebuild, not the library. The persist callback runs only after an await, so `mediaRepo` is initialised by the time it reads it.
	const mediaRepo = new MediaRepository(db, (m) => {
		void (async () => {
			try {
				const next = (await updateSidecar(m.id, (prev) => sidecarFromMedia(m, Date.now(), prev)))!;
				mediaRepo.setCanonical(m.id, canonicalsOf(next));
				if (next.library.tags.length) mediaRepo.setTags(m.id, 'tag', next.library.tags);
			} catch {
				/* the sidecar is the durable record, not the live one — never fail a flip over it */
			}
		})();
	});
	hydrateMediaCatalog(mediaRepo.all(), mediaById);
	// D-37: On deck is the next turn that can play, under the room's order, so a ready turn that leaves it is cleared.
	state.onDeckOf = (list) =>
		nextPlayable(
			list as QueueEntry[],
			mediaById,
			orderingOf({
				getSettings: () => settings.getEffective(activeRoomId),
				listSingers: () => singers.listPublic(activeRoomId)
			})
		).next?.id ?? null;

	// SYNCHRONOUS and BEFORE the party is serveable: a stranded song must never be OBSERVABLE as stranded, and deferring this hands the first /api/library load the exact row it repairs. Idempotent; wrapped as above.
	try {
		const recovered = reconcileStrandedGates(mediaById, {
			findLiveJob: (mediaId, jobType) => jobs.findLive(mediaId, jobType),
			persist: (m) => mediaRepo.upsert(m)
		});
		if (recovered.length > 0)
			console.log(
				`[core] settled ${recovered.length} stale readiness gate(s) with no live job: ${recovered.join(', ')}`
			);
	} catch (err) {
		console.warn(`[core] stale readiness-gate reconciliation skipped: ${(err as Error).message}`);
	}

	/* THE CENSUS, and it belongs HERE, one line below the pass whose own sentence it finishes: `reconcileStrandedGates` already knows correctly that a gate will never close, and then never looks at the QUEUED ENTRIES its own settle just orphaned. Those entries are the dead turns — a turn the rotation holds a slot for and skips on every pass. READ-ONLY, after the reconcile so a gate it just settled is counted as what it now is, and never a repair: see the sweep further down for why nothing is written and nothing is broadcast. One line at boot plus the sweep's "what died while we were watching" is the whole operator story; about a hundred of these had accumulated across four separate days on the owner's own box with no line in any log, found only by a hand-written SQL join.
	   IT ALSO SITS ABOVE THE `lyrics backfill` BOOT PASS, and that one is not free: the pass enqueues an `align` job for every stems-ready song with no word-level timing, which is precisely a song whose lyrics gate is open — so a turn on one of those is counted dead HERE and revived seconds later, making this line briefly overstated rather than wrong-forever. Measured zero such songs on the owner's copy (every stems-ready row there has its lyrics gate closed), and the ordering is still the right one: the backfill is async and may be disabled by `ENCORE_LYRICS_BACKFILL=0`, so waiting on it would mean a census that sometimes never runs. The sweep below never repeats the overstatement: by the time it first runs the `align` job exists, `mediaWithOutstandingJob` sees it, and the song is simply not dead.
	   Wrapped like the pass above, for the same reason: a census must never be the thing that stops a party starting. */
	try {
		const outstanding = jobs.mediaWithOutstandingJob();
		const dead = deadTurns(state.entries, mediaById, (mediaId) => outstanding.has(mediaId));
		if (dead.length > 0) {
			const songs = new Set(dead.map((d) => d.mediaId)).size;
			const singers = new Set(dead.map((d) => d.singerId)).size;
			console.warn(
				`[core] ${dead.length} queued turn(s) over ${songs} song(s), held by ${singers} singer(s), can never be` +
					' made ready — nothing is in flight and no job is left that could finish them. The rotation skips each' +
					' one on every pass. A turn whose STEMS gate is open carries a retry on its /queue card; one whose' +
					' stems are ready but whose LYRICS gate is open does not — see the note on this predicate'
			);
		}
	} catch (err) {
		console.warn(`[core] dead-turn census skipped: ${(err as Error).message}`);
	}

	// ONE probe for the whole app, so a stem silent enough to refuse at publish time is silent enough to refuse a guide link. Declared ABOVE the boot passes and the hub that close over it: below them it is only initialised in time because every pass awaits first, which is a microtask-ordering accident rather than a guarantee.
	const loudness = ffmpegLoudnessProbe();

	// Declared ABOVE the boot passes for the same reason `loudness` is: the library-scan pass closes over it,
	// and reaching it through the app literal below would only work by microtask-ordering accident.
	const localLibrary = new LocalLibrary();
	const probeMedia = ffmpegMediaProbe();
	// An unchanged file is not probed again (#1657).
	const probeLibraryFile = rememberedProbe(
		(ref) => {
			const abs = safeMediaPath(ref);
			try {
				return abs ? statSync(abs) : null;
			} catch {
				return null;
			}
		},
		async (ref) => {
			const abs = safeMediaPath(ref);
			return abs ? await probeMedia(abs) : null;
		}
	);
	// Boot, the folder watch and the host's "Look for new files" all run this, one scan at a time.
	const scanLocalLibrary = serialScan(async () => {
		const dir = join(mediaRoot(), 'library');
		// No folder is an empty library, so the first press after it appears counts what it holds (#1713).
		if (!existsSync(dir)) return void localLibrary.index([]);
		const files = readdirSync(dir);
		const { tracks, skipped } = await scanLibrary(files, probeLibraryFile);
		probeLibraryFile.keepOnly(files.map((f) => `library/${f}`));
		localLibrary.index(tracks);
		if (tracks.length > 0) console.log(`[core] library: indexed ${tracks.length} track(s) from ${dir}`);
		if (skipped.length > 0) {
			// Named, because "my song is not in search" is otherwise indistinguishable from a broken scan.
			console.warn(
				`[core] library: skipped ${skipped.length} file(s) with no readable duration (${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? ', …' : ''}) — a link that leads outside media, not decodable, or ffmpeg is missing`
			);
		}
	});

	// Each pass is ISOLATED: one throwing must not skip the rest, and its failure must be NAMED rather than folded into one catch that cannot say which pass died.
	const bootTasks: BootTask[] = [
		{
			name: 'sidecar restore + backfill',
			run: async () => {
				// Both directions, which is what makes the volume portable: drop it on a new box, or delete the SQLite file, and the library comes back.
				const restored = await rebuildIndexFromMeta({
					hasMedia: (id) => mediaById.has(id),
					// The row only: the song came from its sidecar, and the browse sync below writes its canonicals and tags.
					upsert: (m) => {
						mediaById.set(m.id, m);
						mediaRepo.indexRow(m);
					}
				});
				if (restored > 0) console.log(`[core] restored ${restored} media from sidecars in meta/`);
				const written = await backfillSidecars(mediaRepo.all(), Date.now());
				if (written > 0) console.log(`[core] backfilled ${written} sidecars into meta/`);
				const swept = await sweepSidecarTemps(Date.now());
				if (swept > 0) console.log(`[core] removed ${swept} leftover sidecar temp files from meta/`);
			}
		},
		{
			name: 'browse index sync',
			run: async () => {
				// Its own pass because backfilling a sidecar does not go through upsert, so without it browse only sees songs touched since the process started.
				let indexed = 0;
				// One SQLite write per song, so a large library is synced in slices (#1297): 3,000 held the loop 12 s.
				const letIn = slicer();
				const snapshots = await readAllSidecars();
				await browseSyncTestHold();
				for (const snapshot of snapshots) {
					await letIn();
					// Read again in the song's write-queue turn, and apply before any other await: a rename made while
					// the pass yielded is then either read here or written after this (#1305 review).
					const sc = (await readSidecarInOrder(snapshot.id)) ?? snapshot;
					const canonical = canonicalsOf(sc);
					mediaRepo.setCanonical(sc.id, canonical);
					// The tag index too, as a sidecar write does: the restore above writes the row alone (#2614).
					if (sc.library.tags.length) mediaRepo.setTags(sc.id, 'tag', sc.library.tags);
					// The RUNTIME map too, not just the index: hydrate ran synchronously while this pass is async, so DB-only mirroring leaves in-memory Media without canonicals for the process's life. Patch ONLY these fields — a wholesale replace undoes an entry that flipped to processing since hydrate.
					const live = mediaById.get(sc.id);
					if (live) {
						if (canonical.artist) live.artistCanonical = canonical.artist;
						if (canonical.title) live.titleCanonical = canonical.title;
					}
					indexed++;
				}
				if (indexed > 0) console.log(`[core] browse index synced from ${indexed} sidecars`);
			}
		},
		{
			// Up for grabs picks from the catalog, which the two passes above have only now filled and titled: a pick made
			// earlier in boot was empty or showed raw titles, and is reused for a minute. Pick afresh and tell the room (#2636).
			name: 'up for grabs after the library',
			run: async () => app.publish(roomSyncOf(app, true))
		},
		{
			name: 'guiding-track backfill',
			// Set ENCORE_VOCALS_BACKFILL=0 to skip.
			enabled: () => process.env.ENCORE_VOCALS_BACKFILL !== '0',
			run: async () => {
				// Pure filesystem work — nothing to queue, nothing competing with a live process. A silent stem is counted but deliberately NOT linked.
				const res = await backfillVocalsRefs(mediaById.values(), {
					resolve: (ref) => safeMediaPath(ref),
					exists: (abs) => existsSync(abs),
					measure: async (abs) => {
						const reading = await loudness(abs);
						if (!reading) return 'unknown'; // no ffmpeg — cannot judge, do not pretend to
						return isDigitalSilence(reading) ? 'silent' : 'audible';
					},
					link: (id, ref) => {
						// Runtime map AND the durable index: the first is what the player reads, the second survives a restart.
						const live = mediaById.get(id);
						if (!live) return;
						live.vocalsRef = ref;
						mediaRepo.upsert(live);
					}
				});
				if (res.linked > 0) console.log(`[core] guiding track: linked the vocals stem for ${res.linked} song(s)`);
				if (res.unmeasured > 0) {
					// Named separately from `linked`: trusted, not verified. Two causes an operator must tell apart — no ffmpeg on PATH, or a stripped build that cannot demux this format.
					console.log(
						`[core] guiding track: linked ${res.unmeasured} song(s) WITHOUT a loudness check —` +
							' no usable probe (ffmpeg missing, or a build with no AAC/FLAC demuxer).' +
							' Set FFMPEG_BIN to a full ffmpeg; until then a silent stem cannot be detected'
					);
				}
				if (res.silent > 0) {
					console.log(
						`[core] guiding track: ${res.silent} song(s) have a SILENT vocals stem — not linked, re-process to fix`
					);
				}
				if (res.missing > 0) {
					console.log(
						`[core] guiding track: ${res.missing} processed song(s) have no vocals stem on disk (re-process to add one)`
					);
				}
			}
		},
		{
			name: 'lyrics backfill',
			// Set ENCORE_LYRICS_BACKFILL=0 to skip (e.g. mid-party on a slow box).
			enabled: () => process.env.ENCORE_LYRICS_BACKFILL !== '0',
			run: async () => {
				// LOWEST priority, so a singer's live process always jumps the whole backfill queue; dedup on (mediaId, jobType) makes a restart idempotent.
				const need = needsLyricsBackfill(mediaById.values());
				for (const id of need) {
					jobs.enqueue(id, 'align', BACKFILL_PRIORITY, Date.now());
					markLyricsQueued(id, mediaById);
				}
				if (need.length > 0) {
					console.log(
						`[core] lyrics backfill: queued ${need.length} align job(s) for already-processed songs` +
							' (lowest priority; ENCORE_LYRICS_BACKFILL=0 to skip)'
					);
					app.workerHub.dispatch();
				}
			}
		},
		{
			name: 'recompress legacy stems',
			run: async () => {
				// In place, since the bytes are already here: no download and no Demucs run. Eviction is the wrong tool — it would drop those songs until re-processed.
				const targets = planRecompress(mediaRepo.all());
				if (targets.length === 0) return;
				const rc = await recompressLegacyStems(targets, ffmpegTranscoder());
				// Always report: converting NOTHING and failing everything must not look like having nothing to do.
				console.log(
					`[core] recompress: ${rc.converted}/${targets.length} legacy stems converted, ` +
						`${(rc.bytesBefore / 1e6).toFixed(1)} MB → ${(rc.bytesAfter / 1e6).toFixed(1)} MB ` +
						`(reclaimed ${((rc.bytesBefore - rc.bytesAfter) / 1e6).toFixed(1)} MB)` +
						(rc.skipped ? `, ${rc.skipped} skipped` : '') +
						(rc.failed ? `, ${rc.failed} FAILED — ${transcodeDiagnostics.lastError || 'ffmpeg unavailable'}` : '')
				);
				// Through upsert, so the sidecar follows.
				for (const [mediaId, ref] of rc.newRefs) {
					const live = mediaById.get(mediaId);
					if (live && live.instrumentalRef !== ref) {
						live.instrumentalRef = ref;
						mediaRepo.upsert(live);
					}
				}
			}
		},
		{
			name: 'derived eviction',
			// Unset by default — a party box must not silently delete.
			enabled: () => retentionCapBytes() !== null,
			run: async () => {
				// `audio/` and `meta/` are never candidates.
				const cap = retentionCapBytes();
				if (cap === null) return;
				const ready = mediaRepo.listReady();
				// One listing of the fix documents for the whole pass: one per song was quadratic (#1279 review).
				const edits = editRefsByMedia();
				// Counted in slices, so phones and the TV are answered while a large library is counted (#1297).
				const sizes = await derivedBytesOfAll(ready, edits);
				// The sidecar read waits behind a Keep still in the queue.
				const { candidates, kept, keptBytes } = await evictionCandidates(
					ready,
					sizes,
					playlists.lastAddedByOrigin(),
					readSidecarInOrder
				);
				// Never strip a process out from under a live or queued entry: hydrate() restored the queue BEFORE this pass, so a restart mid-party with the cap set would otherwise evict the playing song. Kept songs are never evicted either.
				const protectedIds = new Set<string>([...entries.map((e) => e.mediaId), ...kept]);
				const currentMediaId = playback ? entries.find((e) => e.id === playback.currentEntryId)?.mediaId : undefined;
				if (currentMediaId) protectedIds.add(currentMediaId);
				const doomed = planEviction(candidates, cap, protectedIds);
				let freed = 0;
				let evicted = 0;
				for (const id of doomed) {
					const live = mediaById.get(id);
					if (!live) continue;
					const bytes = await evictUnlessKept(live, { jobs, upsert: (m) => mediaRepo.upsert(m), edits });
					if (bytes === null) continue; // kept since the plan was made
					freed += bytes;
					evicted++;
					// `canceled` is the quiet exit: open phones settle the song to not made and re-read Library.
					app.publish({ type: 'media:status', mediaId: id, status: 'canceled', pct: 0 });
				}
				if (evicted > 0) {
					console.log(
						`[core] retention: evicted derived artifacts for ${evicted} songs, freed ${(freed / 1e6).toFixed(1)} MB (cap ${(cap / 1e9).toFixed(1)} GB)`
					);
				}
				if (keptBytes > 0.9 * cap) {
					console.warn(
						`[core] retention: kept songs use ${(keptBytes / 1e9).toFixed(1)} of ${(cap / 1e9).toFixed(1)} GB; none of them is evicted` +
							(doomed.length ? `, so these unkept songs went instead: ${doomed.join(', ')}` : '')
					);
				}
			}
		},
		{ name: 'local library scan', run: scanLocalLibrary }
	];

	// Detached — boot must not wait on it. Per-pass isolation lives in runBootMaintenance.
	void runBootMaintenance(bootTasks, (msg) => console.warn(`[core] ${msg}`));
	watchLibrary(join(mediaRoot(), 'library'), () =>
		scanLocalLibrary().catch((err) => console.warn('[core] library: rescan failed:', err))
	);

	// The sinks are read THROUGH app, so server.ts can replace the socket map at boot without rebuilding the hub. plays/workerHub/reaper are CIRCULAR with app, so they capture it by reference and are only placed into the literal below — hence `let`, not `const`.
	// eslint-disable-next-line prefer-const
	let app: EncoreApp;

	// TWICE, deliberately: the SIDECAR carries the lifetime total retention's LRU reads, the LOG one row per performance — the only source that can answer WHEN, since queue_entries is wiped every flush. The log write is synchronous; the sidecar stays fire-and-forget so file I/O never delays the song starting.
	const plays = new PlayTracker((mediaId, entryId) => {
		playLog.record(mediaId, entryId, app.now());
		// No sidecar means not in the library (a plain search result): nothing to record against.
		updateSidecar(mediaId, (side) =>
			side ? { ...side, library: { ...side.library, ...bumpPlay(side.library, app.now()) } } : null
		).catch(() => {
			/* a lost play count is not worth a failed playback */
		});
	});

	const roomSync = () => roomSyncOf(app);

	const workerHub = new WorkerHub({
		jobs,
		attempts,
		registry: workers,
		savedWorkers,
		mediaById,
		// Three-way on purpose: unmeasurable is NOT silence, so only a POSITIVE reading refuses a completion — no ffmpeg on the host must not become a self-inflicted outage.
		verifyInstrumental: async (ref) => {
			const abs = safeMediaPath(ref);
			if (!abs || !existsSync(abs)) return 'unknown'; // nothing to measure; the publish path judges the ref
			const reading = await loudness(abs);
			if (!reading) return 'unknown'; // no ffmpeg, a timeout, or an unreadable file
			return isDigitalSilence(reading) ? 'silent' : 'audible';
		},
		toWorker: (workerId, cmd) => app.toWorker(workerId, cmd),
		// No guide mix means the on-disk one was built from stems this frame replaced. A stale mix is structurally indistinguishable from a current one, so the next boot's backfill would adopt it.
		discardGuideMix: (mediaId) => {
			const abs = safeMediaPath(guideMixKey(mediaId));
			if (!abs) return;
			try {
				rmSync(abs, { force: true });
			} catch {
				/* best effort — a file we cannot remove is re-probed by the next backfill */
			}
		},
		broadcast: (e) => app.publish(e),
		// Remote workers pull source and push stems via this store config.
		mediaStore: mediaStoreConfig,
		// EFFECTIVE (global+room), so the room's downward-only quality ceiling actually reaches dispatch.
		getSettings: () => app.settings.getEffective(app.activeRoomId),
		// D-15 B7: the jobs-at-once count the admin set, sent again after each hello.
		configFor: (workerId) => liveConfigFor({ settings: app.settings, savedWorkers }, workerId),
		// Whose "no maker" a worker's arrival makes untrue: the queued turns, read at that moment.
		queueEntries: () => state.entries,
		currentEntryId: () => state.playback.currentEntryId ?? null,
		deleteRefs: (refs) => {
			for (const ref of refs) {
				const abs = safeMediaPath(ref);
				if (!abs) continue;
				try {
					rmSync(abs, { force: true });
				} catch {
					/* best effort — a file left behind is removed with the song (delete.ts) */
				}
			}
		},
		writeRef: (ref, bytes) => {
			const abs = safeMediaPath(ref);
			if (!abs) throw new Error(`not a store ref: ${ref}`);
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, bytes);
		},
		// Persist the ready flip, or the next boot re-processes a song already on disk.
		persistMedia: (mediaId) => {
			const m = mediaById.get(mediaId);
			if (m) mediaRepo.upsert(m);
		},
		// queue:sync FIRST, so clients get the new ready status BEFORE reconcile — otherwise the TV's cached media stays 'queued' until a later sync.
		onMediaReady: () => {
			app.publish(roomSync());
			// Not optional garnish: reconcileOnReady picks what plays next, so without them it uses fair rotation while clients see the ordering the room actually chose.
			reconcileOnReady({
				state,
				publish: (e) => app.publish(e),
				mediaById,
				listSingers: () => app.singers.listPublic(app.activeRoomId),
				getSettings: () => app.settings.getEffective(app.activeRoomId),
				onNowPlaying: (e) => {
					app.plays.onNowPlaying(e);
					onStaged(app, e?.id ?? null);
				},
				onSang: (singerId) => app.singers.markSang(singerId, app.now()),
				stageHeld: () => stageHeld(app)
			});
		},
		// The maker verdict moved (a worker joined, or the last one has been gone the grace): every screen re-reads it,
		// held turns with it (D-12), and the `maker` box warning moves now rather than at the next timed check.
		onMakerChange: () => {
			app.publish(roomSync());
			void app.checks.refresh(app).catch(() => {});
		},
		now: () => app.now()
	});

	/* THE DEAD-TURN SWEEP — READ-ONLY. `deadTurns` (jobs/dead-turns.ts) is the only thing in the system that can tell a turn the rotation will never play from one still cooking, because the test is "no live job can still close the gate" and the ledger that answers it is server-side. IT WRITES NOTHING AND BROADCASTS NOTHING, and both halves are deliberate:
	   · NOTHING IS WRITTEN because there is no inconsistency to repair — a dead turn's media is already `stem_status='none'` with its gate settled and nothing in flight, which is the state this system's own invariants say is correct. A write is also the one thing that cannot be taken back: the ~100 such entries on the owner's library copy are spread over ~80 distinct singers (round numbers deliberately — see dead-turns.ts on why the exact counts are not worth pinning in a comment), so a predicate bug that DELETED them destroys turns that many separate people asked for, where the same bug in a reader costs a wrong log line.
	   · NOTHING IS BROADCAST because the phone already derives this card itself, and better. Every `queue:sync` carries the media, so `queueCardKind`'s unacquired arm draws a --warn stalled card with an inline retry with no help from here. The only thing a `media:status` frame can say is 'failed', which flips that card to the ran-and-died copy, takes the RETRY off it (`onretry` is wired on the stalled kind alone) and toasts the holder about a turn that may have died days ago. The room is not the party missing a witness.
	   THE OPERATOR IS, and the census above says why. That is what this prints. */
	const deadTurnWatch = new DeadTurnWatch();
	const sweepDeadTurns = () => {
		const entries = state.entries;
		// The QUERY is what an empty queue skips, and only the query: `mediaWithOutstandingJob` is the sole I/O here, and with no queued entry there is no media to ask it about.
		let dead: DeadTurn[] = [];
		if (entries.length > 0) {
			const outstanding = jobs.mediaWithOutstandingJob();
			dead = deadTurns(entries, mediaById, (mediaId) => outstanding.has(mediaId));
		}
		// THE WATCH IS STEPPED ON EVERY PASS, INCLUDING AN EMPTY ONE, and returning above it would be the bug: its prune is one rule ("a media absent from this pass leaves both sets"), so skipping the call freezes the sets rather than clearing them — a song announced dead, drained from the queue, then re-queued and still dead would never announce again, and the silent first-pass adopt would be deferred to the first non-empty pass. Stepping with the empty set costs nothing and is the honest input: nothing is dead right now.
		// What the watch DECIDES is what counts as news: two consecutive passes (which closes the queue()→process() window with no clock) and once per media (which stops a 3s tick reprinting the standing population forever — that one is the boot census above, printed once).
		const newly = deadTurnWatch.step(new Set(dead.map((d) => d.mediaId)));
		if (newly.length === 0) return;
		// Turns, not just songs: one media holds ten of them on the owner's copy, and ten guests is a different sentence from one song.
		const turns = dead.filter((d) => newly.includes(d.mediaId)).length;
		console.warn(
			`[core] ${turns} queued turn(s) over ${newly.length} song(s) can no longer be made ready —` +
				` the rotation will skip them: ${newly.join(', ')}.` +
				' Retryable from the /queue card when the stems gate is the open one; see the predicate note for the' +
				' lyrics-gate case, which this census counts but the card cannot yet offer a way out of'
		);
	};

	let lastAttemptPrune = 0;
	let personPrune: (() => void) | null = null;
	let nightSweep: (() => void) | null = null;
	// A lease expiry may have changed capacity, so redispatch.
	const reaper = new JobReaper(jobs, {
		onReaped: () => workerHub.dispatch(),
		// EVERY tick, not only when sweep() reaps something: dispatch() is event-driven, so on an EMPTY fleet nothing else ever calls it and a job with no capable worker parks queued forever.
		// The dead-turn sweep rides the SAME tick rather than taking a timer of its own: core has exactly two periodic timers (this 3s reaper and MEMBERSHIP_SWEEP_MS in server.ts), and `onTick`'s own doc is written for precisely this class of purely time-based check. Dispatch runs FIRST because it is what fails an unservable job, so a turn that dies on this tick is seen dead on this tick rather than one tick later.
		onTick: () => {
			workerHub.dispatch();
			workerHub.settle();
			sweepDeadTurns();
			const now = app.now();
			if (now - lastAttemptPrune >= ATTEMPT_PRUNE_EVERY_MS) {
				lastAttemptPrune = now;
				attempts.pruneFinishedBefore(now - ATTEMPT_RETENTION_MS);
			}
			// Daily as well as at boot, so a core that runs for months still drops people whose phones all went idle.
			(personPrune ??= dailyPersonPrune(app, now))();
			(nightSweep ??= dailyNightSweep(app, now))();
			// Every tick: an unused grace's salt must not outlive its window (docs/SERVER.md#kept-people).
			app.people.clearExpiredGrace(now);
		},
		// A reaper-killed process reaches terminal `failed` without the worker reporting it, so it never hits worker-hub's onFailed. The SAME shared epilogue must run here, or the phone stays pinned on the processing percentage forever.
		// THE SINKS COME FROM THE HUB, not a bag built here. This call site used to pass `{ broadcast, mediaById }` and no `persist`, so a reaper-killed process settled its stem gate IN MEMORY ONLY while the stored row kept saying 'queued' — and `hydrateMediaCatalog` then won at the next boot, resurrecting the stranding the settle exists to prevent (repaired only incidentally, one boot later still, by `reconcileStrandedGates`). `TerminalFailureDeps.persist` is optional in the TYPE and required for durability, which is exactly the mistake a second assembly site invites; `WorkerHub.terminalFailureSinks()` is the one bag.
		onFailed: (job) => reportTerminalFailure(job, 'reaper', workerHub.terminalFailureSinks()),
		// The PUSH half of the ownership guard. A worker may be 40 minutes into a separation when its lease
		// expires; without this it finishes and publishes over whoever the job was reassigned to, and the last
		// writer wins with no error anywhere.
		onRevoked: (jobId, workerId, reason) => workerHub.revoke(jobId, workerId, reason)
	});

	app = {
		db,
		state,
		singers,
		people: new PeopleRepository(db),
		hostKey,
		rooms,
		activeRoomId,
		presence: new PresenceTracker(),
		plays,
		jobs,
		attempts,
		playLog,
		nights: new NightLog(db),
		playlists,
		crates,
		searchLog: new SearchLog(db),
		signer: createSigner(),
		checks: new RoomChecks(db),
		settings,
		bans: new BanList(settings),
		tvExtras: new TvExtras(settings),
		reaper,
		workers,
		savedWorkers,
		workerHub,
		mediaById,
		media: mediaRepo,
		localLibrary,
		rescanLibrary: scanLocalLibrary,
		youtube: new YouTubeResolver(ytDlpSearch),
		ytmusic: new YouTubeResolver(innerTubeMusicSearch()),
		spotify: new SpotifyResolver((q, n) => spotifySearch(q, n)),
		popularity: createPopularityTracker(),
		mediaStore,
		mediaStoreConfig,
		pendingDeletes: new PendingDeletes((mediaId) =>
			finishDelete(mediaId, {
				remove: (id) => {
					deleteSongNow(app, id);
					// D-46: a deleted song's open lyrics reports close with it.
					new LyricsReports(app.db).closeForMedia(id, 'fixed', 'admin:delete', app.now());
				},
				// Kept inside the window: back on every screen, as an Undo would bring it.
				restore: (id) => {
					console.log(`[core] library: ${id} was kept during its Undo window, so it was not deleted`);
					app.publish({ type: 'media:status', mediaId: id, status: 'ready', pct: 100 });
				}
			})
		),
		surpriseHolds: new SurpriseHolds(),
		phases: createPhases({
			now: () => app.now(),
			localMinutes: (ms) => {
				const host = app.rooms.host(app.activeRoomId)?.by.singerId;
				return minutesIn(ms, phaseZone(process.env.TZ, roomPhoneZone(app.phoneZones, host, app.phoneZone)));
			},
			stage: () => stageNow(app),
			host: () => app.rooms.host(app.activeRoomId)?.by ?? null,
			load: () => app.rooms.phase(app.activeRoomId),
			save: (patch) => app.rooms.setPhase(app.activeRoomId, patch),
			// C-07's times (D-43), so a change reaches the next tick.
			times: () => {
				const { phasePeakAt, phaseLateAt } = app.settings.getRoom(app.activeRoomId);
				return { peakAt: phasePeakAt, lateAt: phaseLateAt };
			}
		}),
		// No-op sinks until server.ts wires Bun.serve; routes and state still work without them.
		publish: () => {},
		publishTv: () => {},
		toWorker: () => {},
		syncRoom: () => app.publish(roomSync()),
		upForGrabs: grabsSource({
			enabled: () => app.settings.getRoom(app.activeRoomId).upForGrabs,
			idle: () => queueIdle(state),
			pick: () => upForGrabsFor(app),
			stillOffered: (id) => {
				const m = mediaById.get(id);
				return !!m && offerable(m) && !app.pendingDeletes.has(id);
			},
			now: () => app.now()
		}),
		now: () => Date.now()
	};

	// D-46: a merge a restart caught inside its Undo window runs now, as its timer would have.
	settleMerges(db, app.people);
	// A restart drops every worker WS session, so an assigned/running row is orphaned. One-shot, before server.ts starts the reaper tick loop.
	app.reaper.recoverOnBoot();
	// A re-separation held for its song's turn when core stopped is held again, and swapped in once the turn ends (#1317).
	workerHub.restoreHeld();
	// What a re-separation replaced or lost but a restart kept from deleting; still held while the song is in its turn.
	// A running or held re-separation's files are spared: the song does not name them yet.
	workerHub.retireStale(staleStemsOnDisk(mediaById.values(), (mediaId) => workerHub.writingTags(mediaId)));
	// A worker test a restart cut short left its sample and outputs, which nothing names (D-15 B8).
	clearLeftoverTests(safeMediaPath);

	// A person whose every phone went idle can never come back, so their nights go too.
	pruneIdlePeople(app);
	sweepGuestNights(app);
	void warmDummyHash();

	g[APP_KEY] = app;
	return g[APP_KEY]!;
}

/** A room-wide `queue:sync`, for the hub's own re-sends (a song turned ready, the maker verdict moved, a rename). */
export function roomSyncOf(app: EncoreApp, emptied = false): Extract<ServerEvent, { type: 'queue:sync' }> {
	return syncEvent(app.state, {
		mediaById: app.mediaById,
		listSingers: () => app.singers.listPublic(app.activeRoomId),
		listOnline: () => app.presence.online(),
		getSettings: () => app.settings.getEffective(app.activeRoomId),
		canMake: () => app.workerHub.canMake(),
		canFetch: () => app.workerHub.canFetch(),
		upForGrabs: () => app.upForGrabs?.(emptied)
	});
}

/** For a server-side change that drives applyQueueOp directly, not handleQueueCommand, so a no-op idempotency
 *  ledger is correct. */
export function serverHub(app: EncoreApp, actorSingerId?: string): HubDeps {
	return buildHubDeps(app, {
		broadcast: (e) => app.publish(e),
		actorSingerId,
		listOnline: () => app.presence.online(),
		listAway: () => [],
		seenOp: () => false,
		hasOp: () => false
	});
}

export function deleteSongNow(app: EncoreApp, mediaId: string, actorSingerId?: string): DeleteMediaResult {
	return deleteMediaEntirely(mediaId, {
		hub: serverHub(app, actorSingerId),
		media: app.media,
		cancel: { jobs: app.jobs, toWorker: app.toWorker, now: app.now }
	});
}

/** The host's "Same song?" merge: `dropId` becomes `keepId` everywhere, then is deleted. */
export function mergeSongsNow(app: EncoreApp, keepId: string, dropId: string) {
	return mergeSongs(
		{
			mediaById: app.mediaById,
			pendingDeletes: app.pendingDeletes,
			state: app.state,
			moveHistory: (keep, drop) => moveHistory(app.db, keep, drop),
			publishQueue: () => publishQueue(serverHub(app)),
			remove: (id) => deleteSongNow(app, id)
		},
		keepId,
		dropId
	);
}

/** The statuses that can change whether a song is offerable: progress ticks between them cannot. */
const READINESS = new Set<string>(['queued', 'ready', 'failed', 'canceled']);

/** server.ts calls this at boot to route broadcasts through Bun.serve's native pub/sub. */
export function setPublish(fn: (e: ServerEvent) => void, tv?: (e: ServerEvent) => void): void {
	const app = getApp();
	// Up for grabs rides `queue:sync`, and a queue change sends only a patch, so the queue going empty sends one sync.
	// So does a song's readiness changing while it is empty: a shown song that stops being offerable is replaced then.
	let idle = queueIdle(app.state);
	app.publish = (e) => {
		fn(e);
		const now = queueIdle(app.state);
		if (now && !idle) fn(roomSyncOf(app, true));
		else if (now && e.type === 'media:status' && READINESS.has(e.status)) fn(roomSyncOf(app));
		idle = now;
	};
	if (tv) app.publishTv = tv;
}

/** The genuinely per-socket inputs to a HubDeps bag. Everything else is read off `app` by {@link buildHubDeps}. */
export interface HubDepsPerFrame {
	/** Broadcast to the whole room (Bun pub/sub); the one sink hoisted at boot in server.ts. */
	broadcast: Publish;
	actorSingerId: string | undefined;
	listOnline: () => string[];
	/** Singer ids in the room but unreachable (locked phone, pocket). */
	listAway: () => string[];
	/** Idempotency ledger, RECORD-ON-CHECK — true if already applied, else records it. */
	seenOp: (clientOpId: string) => boolean;
	/** NON-RECORDING peek at the same ledger (validation-failure re-ack path). */
	hasOp: (clientOpId: string) => boolean;
	/** Is a TV connected to this room? Only the socket path can know; see HubDeps.tvConnected. */
	tvConnected?: () => boolean;
}

/**
 * The single place the hub's optional hooks are wired to live services — a new hook goes HERE, not at
 * every composition site. The hubdeps-composition-parity guard asserts this literal fills every optional
 * HubDeps key, so a dropped hook still reds.
 */
export function buildHubDeps(app: EncoreApp, perFrame: HubDepsPerFrame): HubDeps {
	return {
		state: app.state,
		publish: perFrame.broadcast,
		mediaById: app.mediaById,
		listSingers: () => app.singers.listPublic(app.activeRoomId),
		listOnline: perFrame.listOnline,
		listAway: perFrame.listAway,
		tvConnected: perFrame.tvConnected,
		// Held before Start the party (D-39), from End the night until its Undo or close (D-23), and after One more song.
		stageHeld: () => stageHeld(app),
		partyStarted: () => partyStarted(app),
		showsStart: (ids) => app.showsStart?.(ids) ?? false,
		getSettings: () => app.settings.getEffective(app.activeRoomId),
		canMake: () => app.workerHub.canMake(),
		canFetch: () => app.workerHub.canFetch(),
		upForGrabs: () => app.upForGrabs?.(),
		onNowPlaying: (e) => {
			app.plays.onNowPlaying(e);
			onStaged(app, e?.id ?? null);
		},
		onSang: (singerId) => app.singers.markSang(singerId, app.now()),
		recordAdd: (mediaId) => app.popularity.recordAdd(mediaId, app.now()),
		// Stops the process, settles the media back to un-processed, tells the room. No-ops when a shared process is still needed by another entry.
		onEntryRemoved: (mediaId: string, remainingEntries: QueueEntry[]) =>
			cancelJobsForMedia(mediaId, {
				jobs: app.jobs,
				toWorker: app.toWorker,
				remainingEntries,
				now: app.now,
				mediaById: app.mediaById,
				broadcast: perFrame.broadcast
			}),
		// A turn is never booked for a song nothing will make (#1162): the add makes it, as Sing does.
		prepareAdd: (mediaId, singerId) => prepareTurn(app, mediaId, singerId),
		// The add-side mirror: a process filed at NO_QUEUE_PRIORITY is pulled to the turn's rotation position and dispatch kicked. No-ops with no process in flight.
		onEntryAdded: (mediaId: string, entries: QueueEntry[]) =>
			reprioritizeProcessForMedia(mediaId, {
				jobs: app.jobs,
				entries,
				now: app.now,
				dispatch: () => app.workerHub.dispatch()
			}),
		onKeyChanged: (entryId) => app.nights.keyChanged(entryId),
		onTurnEnded: (entry, end, endedWith) => {
			recordTurn(app, entry, end, endedWith);
			if (end === 'failed') app.songFailed?.({ singerId: entry.singerId });
			// D-39: One more song's turn just ended, so the night ends now.
			settleEndAfter(app);
		},
		isDeleting: (mediaId) => app.pendingDeletes.has(mediaId),
		bannedShame: (mediaId) => {
			const m = app.mediaById.get(mediaId);
			return m ? (app.bans?.shameOf(m) ?? null) : null;
		},
		actorSingerId: perFrame.actorSingerId,
		// Read per call from the room's stored host (D-02), so a host who stopped is a guest from the next frame.
		roomGate: (control) => roomGate(app, perFrame.actorSingerId, control),
		seenOp: perFrame.seenOp,
		hasOp: perFrame.hasOp,
		// The actor's kept person rides along, as on every PersonRef, and the room's clock stamps it.
		notice: (n) => {
			const personId = app.singers?.byId(n.by.singerId)?.personId;
			app.roomChanged?.({ ...n, by: personId ? { ...n.by, personId } : n.by, at: new Date(app.now()).toISOString() });
		},
		// One person's phones only (D-07's "said not this time" goes to the inviter alone).
		noticeTo: (singerId, n) => app.toSinger?.(singerId, { t: 'event', e: { kind: 'notice', notice: n } }),
		now: () => app.now()
	};
}
