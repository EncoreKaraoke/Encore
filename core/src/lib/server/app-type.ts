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
import type { AttemptLedger } from './jobs/attempts';
import type { PlayLog } from './media/play-log';
import type { NightLog } from './nights/repository';
import type { Playlists } from './playlists/repository';
import type { Crates } from './crates/repository';
import type { SearchLog } from './songs/search-log';
import type { LyricsReports } from './songs/lyrics-reports';
import type { NeedsYouSeen } from './admin/needs-you-seen';
import type { Signer } from './signed-token';
import type { RoomChecks } from './checks/service';
import type { SavedWorkers } from './jobs/saved-workers';
import type { PhaseStep, Phases } from './realtime/phases';
import type { PersonRef } from '../contract/roles';
import type { ScreensControl } from './rooms/tv-screens';
import type { JobReaper } from './jobs/reaper';
import type { WorkerRegistry } from './jobs/registry';
import type { WorkerHub } from './jobs/worker-hub';
import type { MediaStore, MediaStoreConfig } from './media/store';
import type { PendingDeletes } from './media/library-manage';
import type { ServerEvent, Media, WorkerCommand, UpForGrabsSong } from '../contract';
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
