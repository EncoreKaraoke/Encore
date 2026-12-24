// The app's shape, alone: what `compose.ts` builds and `getApp` (app.ts) keeps. Types only, so any module can name it
// without importing app.ts.

import type { AuthoritativeState } from './state/store';
import type { SingerRepository } from './singers/repository';
import type { PeopleRepository } from './people/repository';
import type { HostKey } from './host-key';
import type { RoomRepository } from './rooms/repository';
import type { PresenceTracker } from './realtime/presence';
import type { PlayTracker } from './media/plays';
import type { DB } from './db/index';
import type { SettingsRepository } from './state/settings-repository';
import type { BanList } from './banned';
import type { TvExtras } from './tv-extras';
import type { LocalLibrary } from './media/local';
import type { YouTubeResolver } from './media/youtube';
import type { SpotifyResolver } from './media/spotify-resolver';
import type { MediaRepository } from './media/repository';
import type { PopularityTracker } from './media/popularity';
import type { JobRepository } from './jobs/repository';
import type { AttemptLedger } from './jobs/attempts-repository';
import type { PlayLog } from './media/play-log-repository';
import type { NightLog } from './nights/repository';
import type { Playlists } from './playlists/repository';
import type { Crates } from './crates/repository';
import type { SearchLog } from './songs/search-log-repository';
import type { TrackMatches } from './lists/track-matches-repository';
import type { LyricsReports } from './songs/lyrics-reports-repository';
import type { NeedsYouSeen } from './admin/needs-you-seen-repository';
import type { Signer } from './signed-token';
import type { RoomChecks } from './checks/service';
import type { SavedWorkers } from './jobs/saved-workers-repository';
import type { Phases } from './realtime/phases';
import type { ScreensControl } from './rooms/tv-screens';
import type { JobReaper } from './jobs/reaper';
import type { WorkerRegistry } from './jobs/registry';
import type { WorkerHub } from './jobs/worker-hub';
import type { MediaStore, MediaStoreConfig } from './media/store';
import type { PendingDeletes } from './media/library-manage';
import type { ServerEvent, Media, WorkerCommand, UpForGrabsSong } from '../contract';
import type { TvLastSong } from '../contract/state';
import type { RoomOutbox } from './ports/room-outbox';
import type { HubDeps } from './realtime/hub';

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
	/** What the outside-list matcher's lookups found, kept 30 days (#6103). */
	trackMatches: TrackMatches;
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
	/** True until boot's meta/ import has put back every song it will (#3451): until then a song missing from
	 *  `mediaById` may only not be back yet, so a read answers `503 starting`, not `404`. */
	restoringMedia: () => boolean;
	/** The boot maintenance passes getApp() starts detached; nothing in the server awaits it. Tests do, so a pass's
	 *  `queue:sync` cannot land mid-test (#5716). OPTIONAL: a test's hand-built app has none. */
	bootMaintenance?: Promise<unknown>;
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
	/** The room's sockets, as routes and domain code may reach them (`ports/room-outbox.ts`). Quiet until `ws/room.ts`
	 *  puts the room's own in. */
	outbox: RoomOutbox;
	/** The hub for a change the server makes itself, not a socket frame (`app-wiring.ts` `serverHub`), filled by
	 *  `compose.ts`. A member, so the leave, remove, night-end and Add all code reaches it without importing the wiring,
	 *  which imports night-end back (#5430: no runtime import cycle). */
	serverHub: (actorSingerId?: string) => HubDeps;
	/** D-42: bumped by every crate change, sent as `room.cratesRev` so an open crate editor refetches. In memory: a
	 *  restart starts again at 0, and a phone refetches on its new snapshot anyway. */
	cratesRev?: number;
	/** The last turn that left the stage tonight: T-02's "Nice one" and its ticker's Last song (#5354), and when a song
	 *  finishing inside End the night's window ended, for the reel's start (#5355). Null from the night's close.
	 *  shortcut: in memory, so a restart forgets it until the next song ends. */
	lastSong?: TvLastSong | null;
	/** A room-wide `queue:sync`, so every screen re-reads a song row a route just changed. OPTIONAL: unit harnesses
	 *  build partial apps. */
	syncRoom?: () => void;
	/** Up for grabs for the TV lobby (`media/up-for-grabs.ts`); `emptied` picks afresh. OPTIONAL as above. */
	upForGrabs?: (emptied?: boolean) => UpForGrabsSong[] | undefined;
	/** The served room's screens, for the host's Screens page. Assigned by `ws/tv.ts`, which owns the TV sockets;
	 *  OPTIONAL as above. */
	screens?: ScreensControl;
	now: () => number;
}
