// Builds the one app: its database, every service, the boot passes and the hub's sinks. `getApp` (app.ts) keeps the
// instance; this file only makes it, and never imports app.ts.

import { AuthoritativeState } from './state/store';
import { SingerRepository } from './singers/repository';
import { PeopleRepository } from './people/repository';
import { settleMerges } from './people/admin';
import { pruneIdlePeople } from './people/keep';
import { warmDummyHash } from './people/accounts';
import { HostKey } from './host-key';
import { KeySessions } from './admin/key-sessions-repository';
import { RoomRepository } from './rooms/repository';
import { PresenceTracker } from './realtime/presence';
import { PlayTracker } from './media/plays';
import { openDb, defaultDbPath } from './db/index';
import { runMigrations, hydrate } from './db/migrate';
import { entryOfRow, sqlitePersistence } from './state/persistence-repository';
import { SettingsRepository } from './state/settings-repository';
import { BanList } from './banned';
import { TvExtras } from './tv-extras';
import { LocalLibrary, rememberedProbe, scanLibrary } from './media/local';
import { ffmpegMediaProbe } from './media/duration';
import { artifactsPresent } from './media/present';
import { YouTubeResolver } from './media/youtube';
import { innerTubeMusicPages, innerTubeMusicSearch } from './media/ytmusic';
import { SpotifyResolver } from './media/spotify-resolver';
import { spotifySearch } from './media/spotify';
import { ytDlpSearch } from './media/ytdlp';
import { materialiseLocal } from './media/online-search';
import { MediaRepository } from './media/repository';
import { hydrateMediaCatalog } from './media/hydrate-catalog';
import { migrateStorageLayout } from './media/migrate-layout';
import { staleStemsOnDisk } from './media/retention';
import { ffmpegLoudnessProbe, isDigitalSilence } from './media/loudness';
import { safeMediaPath } from './media/local-files';
import { guideMixKey, mediaRoot } from './media/paths';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { reportTerminalFailure } from './jobs/process';
import { reconcileStrandedGates } from './jobs/gate-reconcile';
import { deadTurns } from './jobs/dead-turns';
import { exportSidecar } from './media/sidecar';
import { errorLine } from '../error-report';
import { createPopularityTracker } from './media/popularity';
import { JobRepository } from './jobs/repository';
import { AttemptLedger } from './jobs/attempts-repository';
import { PlayLog } from './media/play-log-repository';
import { NightLog } from './nights/repository';
import { Playlists } from './playlists/repository';
import { Crates } from './crates/repository';
import { SearchLog } from './songs/search-log-repository';
import { TrackMatches } from './lists/track-matches-repository';
import { LyricsReports } from './songs/lyrics-reports-repository';
import { NeedsYouSeen } from './admin/needs-you-seen-repository';
import { createSigner } from './signed-token';
import { RoomChecks } from './checks/service';
import { SavedWorkers } from './jobs/saved-workers-repository';
import { liveConfigFor } from './jobs/model-settings';
import { sweepGuestNights, upForGrabsFor } from './nights/service';
import { phaseClockRuns } from './nights/night-end';
import { grabsSource, offerable, queueIdle } from './media/up-for-grabs';
import { createPhases, minutesIn, phaseZone, roomPhoneZone } from './realtime/phases';

/** The song on stage (paused counts) and when it ends at today's position, for D-22's never-mid-song rule. */
function stageNow(app: EncoreApp): { on: boolean; endsAt: number } {
	const { currentEntryId, positionSec } = app.state.playback;
	const entry = currentEntryId ? app.state.entries.find((e) => e.id === currentEntryId) : undefined;
	if (!entry) return { on: false, endsAt: app.now() };
	const left = Math.max(0, (app.mediaById.get(entry.mediaId)?.durationSec ?? 0) - positionSec);
	return { on: true, endsAt: app.now() + left * 1000 };
}
import { JobReaper } from './jobs/reaper';
import { reaperTick } from './tick';
import { WorkerRegistry } from './jobs/registry';
import { WorkerHub } from './jobs/worker-hub';
import { clearLeftoverTests } from './jobs/worker-test';
import { runBootMaintenance, type BootTask } from './boot-maintenance';
import { bootPasses } from './boot-passes';
import { landMadeKey, reconcileOnReady } from './realtime/player';
import { orderingOf } from './realtime/queue-refusals';
import { resolveMediaStoreConfig, LocalMediaStore, type MediaStore, type MediaStoreConfig } from './media/store';
import { ObjectMediaStore, bunS3Client } from './media/object-store';
import { PendingDeletes, finishDelete } from './media/library-manage';
import { serialScan, watchLibrary } from './media/library-watch';
import { nextPlayable } from './rotation';
import { type Media, type QueueEntry, type Ordering } from '../contract';
import type { EncoreApp } from './app-type';
import { deleteSongNow, roomSyncOf, rosterOf, serverHub } from './app-wiring';
import { quietOutbox } from './ports/room-outbox';

/** Object-store is LAZY: the S3 client is constructed only once MEDIA_STORE=object resolves to a usable bucket. */
function buildMediaStore(): { store: MediaStore; config: MediaStoreConfig } {
	const config = resolveMediaStoreConfig(process.env);
	if (config.kind === 'object') {
		return { store: new ObjectMediaStore(bunS3Client(config), config), config };
	}
	return { store: new LocalMediaStore(), config };
}

/** The app, built from nothing: one call per process, from `getApp`. */
export function composeApp(): EncoreApp {
	// File-backed by default, so singers/queue/playback survive a restart. ENCORE_EPHEMERAL=1 forces :memory:.
	const dbPath = process.env.ENCORE_EPHEMERAL === '1' ? ':memory:' : defaultDbPath();
	const { db } = openDb(dbPath);
	runMigrations(db);

	// The persist callback runs only after an await, so `mediaRepo` is initialised by the time it reads it.
	const mediaRepo = new MediaRepository(db, (id) => {
		exportSidecar(id, (x) => mediaRepo.exportOf(x)).catch((err) => {
			// A backup that failed is not worth a failed flip: the row already holds the change.
			console.warn(`[core] meta/ export of ${id} failed: ${errorLine(err)}`);
		});
	});

	// BEFORE anything reads the catalog, and idempotent. WRAPPED because storage housekeeping must never stop the server booting: a box that will not start over an untidy directory is worse than the old layout.
	try {
		const layout = migrateStorageLayout((mediaId, fields) => mediaRepo.setRefs(mediaId, fields));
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
	const hostKey = new HostKey(new KeySessions(db), process.env.ENCORE_ADMIN_TOKEN);
	hostKey.pruneExpired(Date.now());
	// The app's clock, read only once the app is built: a phase change that opens a night stamps it (#5429).
	const rooms = new RoomRepository(db, () => app.now());
	// Minted on first boot, reused after — gives the QR a code and a bare `/join` a room.
	const activeRoomId = rooms.ensureActive(Date.now()).id;
	const presence = new PresenceTracker();
	// The room's order, read live each time: the state's rotation and On deck (below) both take it. It reads the
	// sync's roster, so phones order alike; hydrate orders the boot rows before state holds them.
	const ordering = (): Ordering =>
		orderingOf({
			getSettings: () => settings.getEffective(activeRoomId),
			listSingers: () => rosterOf(singers, rooms, activeRoomId, [...state.entries, ...booted], presence)
		});
	const state = new AuthoritativeState(sqlitePersistence(db, activeRoomId), 250, ordering);
	const { entries, playback } = hydrate(db, activeRoomId);
	let booted = entries.map(entryOfRow);
	state.hydrate(booted, playback);
	booted = [];

	// Jobs' historical half: `jobs` overwrites one row in place, so every past duration would otherwise be lost.
	const attempts = new AttemptLedger(db);
	const playLog = new PlayLog(db);
	const playlists = new Playlists(db);
	const crates = new Crates(db);
	const jobs = new JobRepository(db, attempts);
	const workers = new WorkerRegistry();
	const savedWorkers = new SavedWorkers(db);
	// A Forget whose 10 s timer a restart cut short is final (D-46).
	savedWorkers.purge(Date.now());
	const mediaById = new Map<string, Media>();
	const { store: mediaStore, config: mediaStoreConfig } = buildMediaStore();

	// BEFORE anything reads it, or a restart forgets every song title and re-processes songs whose stems are already on disk. After `db:reset` the boot import puts the library back from meta/.
	hydrateMediaCatalog(mediaRepo.all(), mediaById);
	// D-37: On deck is the next turn that can play, under the room's order, so a ready turn that leaves it is cleared.
	state.onDeckOf = (list) => nextPlayable(list as QueueEntry[], mediaById, ordering()).next?.id ?? null;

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

	// ONE probe for the whole app, so a stem silent enough to refuse at publish time is silent enough to refuse a guide link.
	const loudness = ffmpegLoudnessProbe();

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
		localLibrary.index(tracks, skipped);
		// Not before boot has restored the catalog: its rows are what dedupes a file already made.
		if (!restoringMedia) materialiseLocal(localLibrary.tracks(), mediaById, (m) => mediaRepo.upsert(m));
		if (tracks.length > 0) console.log(`[core] library: indexed ${tracks.length} track(s) from ${dir}`);
		if (skipped.length > 0) {
			// Named, because "my song is not in search" is otherwise indistinguishable from a broken scan.
			console.warn(
				`[core] library: skipped ${skipped.length} file(s) with no readable duration (${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? ', …' : ''}) — a link that leads outside media, not decodable, or ffmpeg is missing`
			);
		}
	});

	// The passes read the app only through these lambdas, and only once they run, after the literal below is built.
	let restoringMedia = true;
	const stemsConverting = new Set<string>();
	const bootTasks: BootTask[] = bootPasses({
		restored: () => {
			restoringMedia = false;
			// A scan that ran before the restore finished left its files for now (#5200).
			materialiseLocal(localLibrary.tracks(), mediaById, (m) => mediaRepo.upsert(m));
		},
		mediaById,
		mediaRepo,
		jobs,
		playlists,
		store: mediaStore,
		loudness,
		queued: () => state.entries,
		scanLocalLibrary,
		publish: (e) => app.publish(e),
		roomSync: () => roomSyncOf(app, { emptied: true }),
		dispatch: () => app.workerHub.dispatch(),
		converting: stemsConverting,
		onStage: () => state.entries.find((e) => e.id === state.playback.currentEntryId)?.mediaId ?? null,
		// As a song made ready does: the new refs first, then the turn that waited for them.
		settled: () => {
			app.publish(roomSync());
			reconcileOnReady(serverHub(app));
		}
	});

	// Detached — boot must not wait on it. Per-pass isolation lives in runBootMaintenance. Kept only so tests can (#5716).
	const bootMaintenance = runBootMaintenance(bootTasks, (msg) => console.warn(`[core] ${msg}`));
	watchLibrary(join(mediaRoot(), 'library'), () =>
		scanLocalLibrary().catch((err) => console.warn('[core] library: rescan failed:', err))
	);

	// The sinks are read THROUGH app, so server.ts can replace the socket map at boot without rebuilding the hub. plays/workerHub/reaper are CIRCULAR with app, so they capture it by reference and are only placed into the literal below — hence `let`, not `const`.
	// eslint-disable-next-line prefer-const
	let app: EncoreApp;

	// TWICE, deliberately: the row carries the lifetime total retention's LRU reads, the LOG one row per performance — the only source that can answer WHEN, since queue_entries is wiped every flush.
	const plays = new PlayTracker((mediaId, entryId) => {
		playLog.record(mediaId, entryId, app.now());
		mediaRepo.bumpPlay(mediaId, app.now());
	});

	const roomSync = () => roomSyncOf(app);

	const workerHub = new WorkerHub({
		jobs,
		attempts,
		registry: workers,
		savedWorkers,
		mediaById,
		// Three-way on purpose: unmeasurable is NOT silence, so only a POSITIVE reading refuses a completion — no ffmpeg on the host must not become a self-inflicted outage.
		verifyInstrumental: async (ref, others = []) => {
			// Every reported stem must be one the TV can fetch, through the same store `/media` serves from.
			if ((await artifactsPresent(mediaStore, [ref, ...others])) === 'missing') return 'missing';
			const abs = safeMediaPath(ref);
			if (!abs || !existsSync(abs)) return 'unknown'; // nothing to measure; the publish path judges the ref
			const reading = await loudness(abs);
			if (!reading) return 'unknown'; // no ffmpeg, a timeout, or an unreadable file
			return isDigitalSilence(reading) ? 'silent' : 'audible';
		},
		toWorker: (workerId, cmd) => app.toWorker(workerId, cmd),
		// No guide mix means the on-disk one was built from stems this frame replaced. A stale mix is structurally indistinguishable from a current one, so the next boot's backfill would adopt it.
		discardGuideMix: (mediaId) =>
			mediaStore.delete(guideMixKey(mediaId)).catch(() => {
				/* best effort — a file we cannot remove is re-probed by the next backfill */
			}),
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
		// #5645: only a TV that can't shift live needs the stage's key made; one that can shifts it at once.
		stageKey: () => {
			const cur = state.entries.find((e) => e.id === state.playback.currentEntryId);
			return cur && app.screens?.canKey?.() === false
				? { mediaId: cur.mediaId, keyShift: state.playback.keyShift }
				: null;
		},
		onKeysMade: (mediaId) => void landMadeKey(serverHub(app), mediaId),
		// Through the store, so an object-store box writes and deletes in its bucket (#3976).
		// All at once, since each is a round trip on a bucket; best effort, as a file left behind goes with the song (delete.ts).
		deleteRefs: async (refs) => void (await Promise.allSettled(refs.map((ref) => mediaStore.delete(ref)))),
		writeRef: (ref, bytes) => mediaStore.put(ref, bytes),
		// Persist the ready flip, or the next boot re-processes a song already on disk.
		persistMedia: (mediaId) => {
			const m = mediaById.get(mediaId);
			if (m) mediaRepo.upsert(m);
		},
		// queue:sync FIRST, so clients get the new ready status BEFORE reconcile — otherwise the TV's cached media stays 'queued' until a later sync.
		onMediaReady: () => {
			app.publish(roomSync());
			// The whole hub, so a turn this starts gets the intro and the Start wait like any other (#3806).
			reconcileOnReady(serverHub(app));
		},
		// The maker verdict moved (a worker joined, or the last one has been gone the grace): every screen re-reads it,
		// held turns with it (D-12), and the `maker` box warning moves now rather than at the next timed check.
		onMakerChange: () => {
			app.publish(roomSync());
			void app.checks.refresh(app).catch(() => {});
		},
		// A job assigned inside a room command is sent once its row commits (#5741).
		afterCommit: (fn) => state.afterCommit(fn),
		now: () => app.now()
	});

	// A lease expiry may have changed capacity, so redispatch.
	const reaper = new JobReaper(jobs, {
		onReaped: () => workerHub.dispatch(),
		// Before `onReaped`'s dispatch, so a job that crashed its worker is not offered straight back (#4786).
		onRequeued: (jobId, attempts) => workerHub.backOff(jobId, attempts),
		// Dispatch, settle, the dead-turn sweep and the daily prunes: tick.ts.
		onTick: reaperTick(() => app),
		// A reaper-killed process reaches terminal `failed` without the worker reporting it, so it never hits worker-hub's onFailed. The SAME shared epilogue must run here, or the phone stays pinned on the processing percentage forever.
		// THE SINKS COME FROM THE HUB, not a bag built here. This call site used to pass `{ broadcast, mediaById }` and no `persist`, so a reaper-killed process settled its stem gate IN MEMORY ONLY while the stored row kept saying 'queued' — and `hydrateMediaCatalog` then won at the next boot, resurrecting the stranding the settle exists to prevent (repaired only incidentally, one boot later still, by `reconcileStrandedGates`). `TerminalFailureDeps.persist` is optional in the TYPE and required for durability, which is exactly the mistake a second assembly site invites; `WorkerHub.terminalFailureSinks()` is the one bag.
		onFailed: (job) => reportTerminalFailure(job, 'reaper', workerHub.terminalFailureSinks())
	});

	app = {
		db,
		state,
		singers,
		people: new PeopleRepository(db),
		hostKey,
		rooms,
		activeRoomId,
		presence,
		plays,
		jobs,
		attempts,
		playLog,
		nights: new NightLog(db),
		playlists,
		crates,
		searchLog: new SearchLog(db),
		trackMatches: new TrackMatches(db),
		lyricsReports: new LyricsReports(db),
		needsYouSeen: new NeedsYouSeen(db),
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
		restoringMedia: () => restoringMedia,
		bootMaintenance,
		media: mediaRepo,
		localLibrary,
		rescanLibrary: scanLocalLibrary,
		youtube: new YouTubeResolver(ytDlpSearch),
		ytmusic: new YouTubeResolver(innerTubeMusicSearch(), { pages: innerTubeMusicPages() }),
		spotify: new SpotifyResolver((q, n) => spotifySearch(q, n)),
		popularity: createPopularityTracker(),
		mediaStore,
		mediaStoreConfig,
		failedSwaps: new Map(),
		playFailures: new Map(),
		stemsConverting,
		pendingDeletes: new PendingDeletes((mediaId) =>
			finishDelete(mediaId, {
				isKept: (id) => mediaRepo.isKept(id),
				remove: (id) => void deleteSongNow(app, id),
				// Kept inside the window: back on every screen, as an Undo would bring it.
				restore: (id) => {
					console.log(`[core] library: ${id} was kept during its Undo window, so it was not deleted`);
					app.publish({ type: 'media:status', mediaId: id, status: 'ready', pct: 100 });
				}
			})
		),
		phases: createPhases({
			now: () => app.now(),
			localMinutes: (ms) => {
				const host = app.rooms.host(app.activeRoomId)?.by.singerId;
				return minutesIn(ms, phaseZone(process.env.TZ, roomPhoneZone(app.phoneZones, host, app.phoneZone)));
			},
			stage: () => stageNow(app),
			started: () => phaseClockRuns(app),
			host: () => app.rooms.host(app.activeRoomId)?.by ?? null,
			load: () => app.rooms.phase(app.activeRoomId),
			save: (patch) => app.rooms.setPhase(app.activeRoomId, patch),
			rollback: (undo) => app.state.onRollback(undo),
			// C-07's times (D-43), so a change reaches the next tick.
			times: () => {
				const { phasePeakAt, phaseLateAt } = app.settings.getRoom(app.activeRoomId);
				return { peakAt: phasePeakAt, lateAt: phaseLateAt };
			}
		}),
		// No-op sinks until server.ts wires Bun.serve; routes and state still work without them.
		publish: () => {},
		toWorker: () => {},
		outbox: quietOutbox(),
		serverHub: (actorSingerId) => serverHub(app, actorSingerId),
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
	settleMerges(app);
	// A restart drops every worker WS session, so an assigned/running row is orphaned. One-shot, before server.ts starts the reaper tick loop.
	app.reaper.recoverOnBoot();
	// A re-separation held for its song's turn when core stopped is held again, and swapped in once the turn ends (#1317).
	workerHub.settlement.restoreHeld();
	// What a re-separation replaced or lost but a restart kept from deleting; still held while the song is in its turn.
	// A running or held re-separation's files are spared: the song does not name them yet.
	void staleStemsOnDisk(mediaById.values(), (mediaId) => workerHub.settlement.writingTags(mediaId), mediaStore).then(
		(stale) => workerHub.settlement.retireStale(stale),
		(err) => console.warn('[core] stems: could not list the stems a restart left:', err)
	);
	// A worker test a restart cut short left its sample and outputs, which nothing names (D-15 B8).
	void clearLeftoverTests(mediaStore);

	// A person whose every phone went idle can never come back, so their nights go too.
	pruneIdlePeople(app);
	sweepGuestNights(app);
	void warmDummyHash();

	return app;
}
