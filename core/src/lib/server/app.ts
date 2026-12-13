// The seam between SvelteKit routes and the WS hub, which share ONE Bun process, so this module-level instance is deliberately the single source of truth. See docs/SERVER.md#authority-and-the-hub.

import { APP_KEY, type GlobalWithApp } from './app-key';
import { AuthoritativeState } from './state/store';
import { SingerRepository } from './singers/repository';
import { PeopleRepository } from './people/repository';
import { settleMerges } from './people/admin';
import { pruneIdlePeople } from './people/keep';
import { warmDummyHash } from './people/accounts';
import { HostKey } from './host-key';
import { hostNow, roomGate } from './rooms/room-gate';
import { RoomRepository } from './rooms/repository';
import { PresenceTracker } from './realtime/presence';
import { PlayTracker, bumpPlay } from './media/plays';
import { openDb, defaultDbPath, type DB } from './db/index';
import { runMigrations, hydrate } from './db/migrate';
import { entryOfRow, sqlitePersistence } from './state/persistence';
import { SettingsRepository } from './state/settings-repository';
import { BanList } from './banned';
import { TvExtras } from './tv-extras';
import { LocalLibrary, rememberedProbe, scanLibrary } from './media/local';
import { ffmpegMediaProbe } from './media/duration';
import { artifactsPresent } from './media/present';
import { YouTubeResolver } from './media/youtube';
import { innerTubeMusicSearch } from './media/ytmusic';
import { SpotifyResolver } from './media/spotify-resolver';
import { spotifySearch } from './media/spotify';
import { ytDlpSearch } from './media/ytdlp';
import { materialiseLocal } from './media/online-search';
import { MediaRepository, hydrateMediaCatalog } from './media/repository';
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
import { cancelJobsForMedia } from './jobs/cancel';
import { reprioritizeProcessForMedia } from './jobs/reprioritize-process';
import { prepareTurn } from './jobs/start-process';
import { failedTonight } from './songs/failed-tonight';
import { updateSidecar, sidecarFromMedia, canonicalsOf } from './media/sidecar';
import { media as mediaTable } from './db/schema';
import { eq } from 'drizzle-orm';
import { createPopularityTracker, type PopularityTracker } from './media/popularity';
import { JobRepository } from './jobs/repository';
import { AttemptLedger } from './jobs/attempts';
import { PlayLog } from './media/play-log';
import { NightLog } from './nights/repository';
import { Playlists } from './playlists/repository';
import { Crates } from './crates/repository';
import { SearchLog } from './songs/search-log';
import { LyricsReports } from './songs/lyrics-reports';
import { NeedsYouSeen } from './admin/needs-you-seen';
import { createSigner, type Signer } from './signed-token';
import { RoomChecks } from './checks/service';
import { SavedWorkers } from './jobs/saved-workers';
import { liveConfigFor } from './jobs/model-settings';
import { recordTurn, sweepGuestNights, upForGrabsFor } from './nights/service';
import { endedView, onStaged, partyStarted, phaseClockRuns, settleEndAfter, stageHeld } from './nights/night-end';
import { grabsSource, offerable, queueIdle } from './media/up-for-grabs';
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
import { reaperTick } from './tick';
import { WorkerRegistry } from './jobs/registry';
import { WorkerHub } from './jobs/worker-hub';
import { clearLeftoverTests } from './jobs/worker-test';
import { runBootMaintenance, type BootTask } from './boot-maintenance';
import { bootPasses } from './boot-passes';
import { publishQueue, reconcileOnReady } from './realtime/player';
import { orderingOf, syncEvent, type HubDeps, type Publish } from './realtime/hub';
import { resolveMediaStoreConfig, LocalMediaStore, type MediaStore, type MediaStoreConfig } from './media/store';
import { ObjectMediaStore, bunS3Client } from './media/object-store';
import { PendingDeletes, finishDelete } from './media/library-manage';
import { serialScan, watchLibrary } from './media/library-watch';
import { deleteMediaEntirely, type DeleteMediaResult } from './media/delete';
import { mergeSongs, moveHistory } from './media/same-song';
import { nextPlayable } from './rotation';
import {
	isPlayable,
	type ServerEvent,
	type Media,
	type WorkerCommand,
	type QueueEntry,
	type UpForGrabsSong,
	type Ordering
} from '../contract';
import type { RoomNotice, ServerFrame } from '../contract/socket';
import type { Cheers, TvLastSong, TvSnapshot } from '../contract/state';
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
	/** Guests' lyrics reports and the admin's closes of them (A-12). */
	lyricsReports: LyricsReports;
	/** The Needs-you items the admin marked seen (D-46). */
	needsYouSeen: NeedsYouSeen;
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
	/** True until boot's sidecar restore has put back every song it will (#3451): until then a song missing from
	 *  `mediaById` may only not be back yet, so a read answers `503 starting`, not `404`. */
	restoringMedia: () => boolean;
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
	/** Songs whose legacy stems boot is re-encoding now: their turns wait (#5509). */
	stemsConverting?: Set<string>;
	/** A song that failed tonight → the failed job, the turn that swapped it and the song it picked (A-06's
	 *  ", picked {swap}"). A later failure of the song is another job, so it names no pick.
	 *  shortcut: in memory, so a restart forgets the picks; persist it if admins miss them after one. */
	failedSwaps?: Map<string, { jobId: string; turnId: string; mediaId: string }>;
	/** A song that failed to play tonight → when (D-11, `failedTonight`); a later good play of it clears it.
	 *  shortcut: in memory, so a restart forgets it; persist it if a failed song comes back after one. */
	playFailures?: Map<string, number>;
	/** Night phases (D-22, `realtime/phases.ts`); `ws/room.ts` ticks it and broadcasts what it changes. */
	phases: Phases;
	/** The IANA zone the latest phone reported on its socket (`?tz=`, server.ts); the phase clock's zone when `TZ` is
	 *  unset (#2346). OPTIONAL: null until a phone says. */
	phoneZone?: string | null;
	/** Each joined phone's last reported zone, by singer, so the host's phone wins (`roomPhoneZone`). OPTIONAL as above. */
	phoneZones?: Map<string, string>;
	publish: (e: ServerEvent) => void; // room broadcast; replaced by server.ts at boot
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
	/** #5161: does some TV show T-03? Assigned by server.ts beside `showsStart`; absent reads as no. */
	tvShowsIntro?: () => boolean;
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
	/** D-32: a fixture room's reaction ticker (`?reactions=`), one `cheers` delta to every socket of the served room, a
	 *  phone's without who (#4308). Assigned by server.ts; OPTIONAL as above. */
	publishFixtureCheers?: (epoch: string, rev: number, cheers: Cheers) => void;
	/** Fixture builds only (#5184): hold the night's end back from one singer's phones (`held`), or let it through
	 *  again. Only the fixture door calls it. Assigned by server.ts; OPTIONAL as above. */
	holdEnd?: (singerId: string, held: boolean) => void;
	/** D-21: ask the TV for a between-songs card (T-10 a newly featured crate, T-11 "Show the night"); it shows once
	 *  the stage is clear, for its `TvTimings` hold. Call `roomChanged` after. Assigned by server.ts; OPTIONAL as above. */
	tvHold?: (card: { kind: 'featured' | 'so-far' }) => void;
	/** The night closed: drop every card on show or waiting. Assigned by server.ts; OPTIONAL as above. */
	tvHoldsClear?: () => void;
	/** The gap's between-songs card is on show (#5264): the next turn starts once it ends. OPTIONAL as above. */
	tvCardsDue?: () => boolean;
	/** End the card on show, for a person's Play; others keep waiting (#5264). OPTIONAL as above. */
	tvCardEnd?: () => void;
	/** The song on stage ended (#5264): a phase switch held for it applies now, and asks its cards. OPTIONAL as above. */
	songEnded?: () => void;
	/** The last turn that left the stage tonight: T-02's "Nice one" and its ticker's Last song (#5354), and when a song
	 *  finishing inside End the night's window ended, for the reel's start (#5355). Null from the night's close.
	 *  shortcut: in memory, so a restart forgets it until the next song ends. */
	lastSong?: TvLastSong | null;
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

// The singleton's slot is app-key.ts's, so a module this one imports can peek at it without importing app.ts (#3906).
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
		media: mediaRepo,
		localLibrary,
		rescanLibrary: scanLocalLibrary,
		youtube: new YouTubeResolver(ytDlpSearch),
		ytmusic: new YouTubeResolver(innerTubeMusicSearch()),
		spotify: new SpotifyResolver((q, n) => spotifySearch(q, n)),
		popularity: createPopularityTracker(),
		mediaStore,
		mediaStoreConfig,
		failedSwaps: new Map(),
		playFailures: new Map(),
		stemsConverting,
		pendingDeletes: new PendingDeletes((mediaId) =>
			finishDelete(mediaId, {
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
			// C-07's times (D-43), so a change reaches the next tick.
			times: () => {
				const { phasePeakAt, phaseLateAt } = app.settings.getRoom(app.activeRoomId);
				return { peakAt: phasePeakAt, lateAt: phaseLateAt };
			}
		}),
		// No-op sinks until server.ts wires Bun.serve; routes and state still work without them.
		publish: () => {},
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
	settleMerges(app);
	// A restart drops every worker WS session, so an assigned/running row is orphaned. One-shot, before server.ts starts the reaper tick loop.
	app.reaper.recoverOnBoot();
	// A re-separation held for its song's turn when core stopped is held again, and swapped in once the turn ends (#1317).
	workerHub.restoreHeld();
	// What a re-separation replaced or lost but a restart kept from deleting; still held while the song is in its turn.
	// A running or held re-separation's files are spared: the song does not name them yet.
	void staleStemsOnDisk(mediaById.values(), (mediaId) => workerHub.writingTags(mediaId), mediaStore).then(
		(stale) => workerHub.retireStale(stale),
		(err) => console.warn('[core] stems: could not list the stems a restart left:', err)
	);
	// A worker test a restart cut short left its sample and outputs, which nothing names (D-15 B8).
	void clearLeftoverTests(mediaStore);

	// A person whose every phone went idle can never come back, so their nights go too.
	pruneIdlePeople(app);
	sweepGuestNights(app);
	void warmDummyHash();

	g[APP_KEY] = app;
	return g[APP_KEY]!;
}

/** The live roster (#3954): tonight's joiners, plus anyone a turn or presence still names, so past parties stay out. */
export function tonightSingers(app: EncoreApp): ReturnType<SingerRepository['listTonight']> {
	return rosterOf(app.singers, app.rooms, app.activeRoomId, app.state.entries, app.presence);
}

/** {@link tonightSingers} from its parts: the room's ordering reads it before `app` exists. */
function rosterOf(
	singers: SingerRepository,
	rooms: RoomRepository,
	roomId: string,
	entries: readonly QueueEntry[],
	presence: PresenceTracker
): ReturnType<SingerRepository['listTonight']> {
	return singers.listTonight(roomId, rooms.startedAt(roomId), [...singerIdsOf(entries), ...presence.known()]);
}

/** Every singer a turn names, its duet partner included. */
const singerIdsOf = (entries: readonly QueueEntry[]): string[] =>
	entries.flatMap((e) => (e.partnerId ? [e.singerId, e.partnerId] : [e.singerId]));

/** A room-wide `queue:sync`, for the hub's own re-sends (a song turned ready, the maker verdict moved, a rename).
 *  `emptied`: the queue just went empty, so Up for grabs picks its songs again. */
export function roomSyncOf(
	app: EncoreApp,
	{ emptied = false }: { emptied?: boolean } = {}
): Extract<ServerEvent, { type: 'queue:sync' }> {
	return syncEvent(app.state, {
		mediaById: app.mediaById,
		listSingers: () => tonightSingers(app),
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
	const out = deleteMediaEntirely(mediaId, {
		hub: serverHub(app, actorSingerId),
		media: app.media,
		cancel: { jobs: app.jobs, now: app.now },
		store: app.mediaStore
	});
	// D-46: a deleted song's open lyrics reports close with it, a merge's dropped song included (#3908).
	if (out.deleted) app.lyricsReports.closeForMedia(mediaId, 'fixed', 'admin:delete', app.now());
	return out;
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
export function setPublish(fn: (e: ServerEvent) => void): void {
	const app = getApp();
	// Up for grabs rides `queue:sync`, and a queue change sends only a patch, so the queue going empty sends one sync.
	// So does a song's readiness changing while it is empty: a shown song that stops being offerable is replaced then.
	let idle = queueIdle(app.state);
	app.publish = (e) => {
		fn(e);
		const now = queueIdle(app.state);
		if (now && !idle) fn(roomSyncOf(app, { emptied: true }));
		else if (now && e.type === 'media:status' && READINESS.has(e.status)) fn(roomSyncOf(app));
		idle = now;
	};
}

/** The genuinely per-socket inputs to a HubDeps bag. Everything else is read off `app` by {@link buildHubDeps}. */
export interface HubDepsPerFrame {
	/** Broadcast to the whole room: `app.publish`, the one sink setPublish wraps at boot, for HTTP and socket alike. */
	broadcast: Publish;
	actorSingerId: string | undefined;
	listOnline: () => string[];
	/** Singer ids in the room but unreachable (locked phone, pocket). */
	listAway: () => string[];
	/** Idempotency ledger, RECORD-ON-CHECK — true if already applied, else records it. */
	seenOp: (clientOpId: string) => boolean;
	/** NON-RECORDING peek at the same ledger (validation-failure re-ack path). */
	hasOp: (clientOpId: string) => boolean;
	/** Is a TV connected to this room? The socket path's own answer; without one, buildHubDeps asks the TV channel
	 *  (`app.screens.connected`). See HubDeps.tvConnected. */
	tvConnected?: () => boolean;
}

/** The inputs that name a frame's sender; the rest of a HubDeps bag is the room's and can be built once. */
export type HubDepsActor = Pick<HubDepsPerFrame, 'actorSingerId' | 'seenOp' | 'hasOp'>;

/** `deps` with its sender swapped for `actor`: the room's hooks are kept, only the sender's own keys are new. */
export function forActor(app: EncoreApp, deps: HubDeps, actor: HubDepsActor): HubDeps {
	const { actorSingerId, seenOp, hasOp } = actor;
	return {
		...deps,
		actorSingerId,
		// Read per call from the room's stored host (D-02), so a host who stopped is a guest from the next frame.
		roomGate: (control) => roomGate(app, actorSingerId, control),
		isHost: () => !!actorSingerId && hostNow(app)?.by.singerId === actorSingerId,
		seenOp,
		hasOp
	};
}

/**
 * The single place the hub's optional hooks are wired to live services — a new hook goes HERE, not at
 * every composition site. The sender's own keys are added by {@link forActor}, so a socket builds the rest once.
 */
export function buildHubDeps(app: EncoreApp, perFrame: HubDepsPerFrame): HubDeps {
	return forActor(app, roomHooks(app, perFrame), perFrame);
}

function roomHooks(app: EncoreApp, perFrame: HubDepsPerFrame): HubDeps {
	return {
		state: app.state,
		publish: perFrame.broadcast,
		mediaById: app.mediaById,
		listSingers: () => tonightSingers(app),
		listOnline: perFrame.listOnline,
		listAway: perFrame.listAway,
		// Boot's resumeWait and every HTTP path build no socket, so they ask the TV channel itself: without it, a held
		// song read "unknown" as "a TV is here" and started with no TV (#4137). No TV channel (a test's app): as before.
		tvConnected: perFrame.tvConnected ?? (() => app.screens?.connected?.() ?? true),
		// Held before Start the party (D-39), from End the night until its Undo or close (D-23), and after One more song.
		stageHeld: () => stageHeld(app),
		cardsDue: () => app.tvCardsDue?.() ?? false,
		stemsBusy: (mediaId) => app.stemsConverting?.has(mediaId) ?? false,
		endCards: () => app.tvCardEnd?.(),
		songEnded: () => app.songEnded?.(),
		nightEnding: () => endedView(app) !== null,
		partyStarted: () => partyStarted(app),
		showsStart: (ids) => app.showsStart?.(ids) ?? false,
		tvShowsIntro: () => app.tvShowsIntro?.() ?? false,
		singerAway: (id) => app.presence.awaySinceOf(id, app.now()) !== undefined,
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
				remainingEntries,
				now: app.now,
				mediaById: app.mediaById,
				broadcast: perFrame.broadcast
			}),
		// A turn is never booked for a song nothing will make (#1162): the add makes it, as Sing does.
		prepareAdd: (mediaId, singerId) => prepareTurn(app, mediaId, singerId),
		failedTonight: (mediaId) => failedTonight(app, mediaId),
		songReady: (mediaId) => {
			const m = app.mediaById.get(mediaId);
			return !!m && isPlayable(m);
		},
		// `?.`: some tests hand in a partial app with no play log.
		wasStaged: (turnId) => (app.playLog?.startedAt(turnId) ?? null) !== null,
		// The add-side mirror: a process filed at NO_QUEUE_PRIORITY is pulled to the turn's rotation position and dispatch kicked. No-ops with no process in flight.
		onEntryAdded: (mediaId: string, entries: QueueEntry[]) =>
			reprioritizeProcessForMedia(mediaId, {
				jobs: app.jobs,
				entries,
				now: app.now,
				dispatch: () => app.workerHub.dispatch()
			}),
		onSwapped: (turnId, from, to) => {
			const job = app.jobs.lastChainJob(from);
			if (job && app.jobs.songFailed(from, app.now()))
				app.failedSwaps?.set(from, { jobId: job.id, turnId, mediaId: to });
		},
		onKeyChanged: (entryId) => app.nights.keyChanged(entryId),
		onTurnEnded: (entry, end, endedWith) => {
			recordTurn(app, entry, end, endedWith);
			if (end === 'failed') app.playFailures?.set(entry.mediaId, app.now());
			else if (end === 'finished') app.playFailures?.delete(entry.mediaId);
			const partnerId = entry.duet?.state === 'joined' ? entry.partnerId : undefined;
			// A song that couldn't play is no last song: the ticker never names it, and the one before stays.
			if (end !== 'failed')
				app.lastSong = {
					turnId: entry.id,
					songId: entry.mediaId,
					singer: { singerId: entry.singerId },
					...(partnerId && { partner: { singerId: partnerId } }),
					// R4C-11: only a song sung to its end says "Nice one".
					skipped: end !== 'finished',
					endedAt: new Date(app.now()).toISOString()
				};
			if (end === 'failed') app.songFailed?.({ singerId: entry.singerId });
			// D-39: One more song's turn just ended, so the night ends now.
			settleEndAfter(app);
		},
		isDeleting: (mediaId) => app.pendingDeletes.has(mediaId),
		bannedShame: (mediaId) => {
			const m = app.mediaById.get(mediaId);
			return m ? (app.bans?.shameOf(m) ?? null) : null;
		},
		// Still present (here or away) or in a turn, a duet partner's included: narrower than `listTonight` on purpose,
		// whose since-Start arm keeps a singer who left (#4602).
		inRoom: (singerId) => app.presence.known().includes(singerId) || singerIdsOf(app.state.entries).includes(singerId),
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
