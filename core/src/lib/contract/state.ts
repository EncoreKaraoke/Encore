// The redesign's room state on the wire: snapshots and deltas for phones, the TV and Admin (03 D-01 and the
// D-items it names). Types only.

import type { NoticeWireKey } from './notices';
import type { WorkerCatalogue, WorkerProfile } from './core/events';
import type { CheerKind, SentCheer } from './ops';
import type { HostState, MyHostInvite, PersonRef, RoomControl } from './roles';
import type { RoomSettings } from './settings';
import type { BanShame } from './banned';
import type { Screen } from './screens';
import type { TvExtraKey, TvExtrasAdmin } from './tv-extras';
import type { EndAfterState, EndedState } from './night';
import type { SignColour } from './sign-colour';
import type { SeeAllShelfId } from './shelves';
import type { VocalRange } from './process/song-profile';

export type { RoomSettings, TvLyricsSettings, TvOnScreenSettings } from './settings';

export type Slot = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type Phase = 'warmup' | 'peak' | 'late';
export type SongState = 'ready' | 'prep' | 'cant' | 'held';
export type TurnStatus = 'queued' | 'preparing' | 'held' | 'failed' | 'picking';

// shortcut: Song and Person carry only the fields 01 §4.2's views read; D-36 and D-20 fill in the rest.
export interface Song {
	id: string;
	title: string;
	artist: string;
	year?: number;
	durationSec: number;
	state: SongState;
	duet: boolean;
	hasGuide: boolean;
	/** The song's one colour on every screen (#3960): `signColourOf(id)`. */
	signColour: SignColour;
	/** D-49, in search results and SongDetail only: absent is not banned. */
	banned?: true;
	shame?: BanShame;
	/** In search results, See all pages, SongDetail (and its alternatives) and Surprise only: how many times it has played on this box,
	 *  every night (C2's "Sung 6× here" from 3, app.js `tagsFor`). Absent is none. */
	sung?: number;
	/** In the same places as `sung`: the box's own path to the song's cover (#5484). Absent draws the groove. */
	art?: string;
	/** In the same places as `sung`, on a `prep` song only: whole minutes the box takes to make it (#5160), from its
	 *  measured rate and the song's length. Absent is unknown, and the tag shows no time. */
	makeMin?: number;
	/** NEW-02, in SongDetail and the room's songs only: the measured vocal range, unshifted (`vocalRangeOf`). Absent
	 *  is no range data, and the Range row is left out. */
	range?: VocalRange;
}

export interface Person {
	singerId: string;
	personId?: string;
	name: string;
	firstName: string;
	slot: Slot;
	here: boolean;
	away: boolean;
	isHost: boolean;
	joinedAt: string;
	awaySince?: string;
	sungTonight: number;
}

export interface Turn {
	id: string;
	singer: PersonRef;
	partner: PersonRef | null;
	/** `asked`: `to` asked to join (`duet.ask`), so the singer answers (#4515). */
	duet: null | { state: 'invited' | 'open' | 'joined'; to?: string; expiresAt?: string; asked?: true };
	songId: string;
	status: TurnStatus;
	place: number | null;
	etaMin: number | null;
	/** True for the singer and for a partner whose duet is 'joined'. */
	mine: boolean;
	keyShift: number;
	/** #4514: the turn's key once a worker has made it, so the TV plays it pre-shifted. A key, not a flag, so an
	 *  optimistic key change on the phone never shows the old key's readiness. Absent at key 0 or while unmade. */
	madeKey?: number;
	/** #5645: the turn's key went to a worker and came back unmade, with nothing still making it. Absent is no. */
	keyUnmade?: true;
	/** The guide level this turn plays at: its own preset, else the room's default. */
	guideLevel: number;
	/** The turn's own guide preset; null while it follows the room's default (#3587). */
	guidePreset: number | null;
	ready: boolean;
	retries: number;
	/** Stepped out of the line: keeps its song, not in the line order. */
	out: boolean;
	round: 1 | 2 | 3 | 4 | 5;
	/** "Surprise song" (#1463): set on the singer's own view only; everyone else already gets the song as a stub. */
	surprise?: true;
	/** A room song ("Everyone's up", D-12 `forRoom`), as `Now.forRoom`. */
	forRoom?: true;
	/** Its song is still being made and is past its estimate: a running step (`makingOverdue`, T-05's figure), or a
	 *  queued song past the time it was given (#5160). */
	overdue?: true;
	/** #5160: whole minutes (at least 1) until its song is made, the wait behind the box's other jobs included. Absent
	 *  when any part is unknown, or once `overdue`. */
	readyMin?: number;
}

export interface BeatData {
	bpm: number | null;
	onsetsMs: number[];
	energy: number[];
	/** The song's three stage-tier colours from the same record, for the TV's Song colours (D-44 `tvBehind: 'beat'`);
	 *  absent for a song with no picture. */
	palette?: string[];
}

export interface Now {
	turnId: string;
	singer: PersonRef;
	partner: PersonRef | null;
	/** The turn's duet, as `Turn.duet`; absent for a solo. An invite lives on through the intro, until the song starts
	 *  (#5332 nit 16), so its invitee answers it here. */
	duet?: Turn['duet'];
	songId: string;
	state: 'intro' | 'playing' | 'paused' | 'instrumental' | 'failed';
	startedAt: string | null;
	/** In its intro (D-37): when the server starts the song by itself, on its clock. G-24's count reads it (#5139). */
	introUntil?: string;
	/** Held for a failure's notice (D-11): the song after a failed one waits, at 0, behind T-06's Couldn't play, until
	 *  the TV's `resume` or, at the latest, this time on the server's clock. `state` reads `paused` meanwhile, but it is
	 *  no pause: nobody sent it, and T-06 shows the notice, not Paused (#5231). A person's play, pause, skip or restart
	 *  ends the hold. */
	heldUntil?: string;
	positionSec: number;
	/** Server time anchor for `positionSec`. */
	positionAt: string;
	/** The rev of the playhead's last move (`AuthoritativeState.headRev`): the TV sends it back on each report, so core
	 *  can drop a report the TV sent before that move reached it (#4207). Absent from a fixture's `now`. */
	headRev?: number;
	durationSec: number;
	pausedBy?: PersonRef;
	/** #5674: who set the key now on stage, its singers included; a singer's phone toasts and says "Sam changed this."
	 *  when it isn't them. Absent at the song's start, which plays the turn's own preset. */
	keyBy?: PersonRef;
	/** #5674: the same as `keyBy`, for the guide level. */
	guideBy?: PersonRef;
	keyShift: number;
	/** #4514: the key the TV's file was made in, picked at the song's start (`PlaybackState.bakedKey`). With
	 *  `keyChange` 'made' it is the key heard, and moves to a key set mid-song once it is made (#5645). Absent: the
	 *  original files. */
	bakedKey?: number;
	/** #5645: on a TV that can't change the key, `keyShift` was tried and the box couldn't make it. */
	keyUnmade?: true;
	/** The guide level the song plays at, as the TV plays it: its own override, else the room's default (#3672). */
	guideLevel: number | null;
	beat?: BeatData;
	lyricsUrl: string | null;
	/** The first sung line's start on the song's clock, seconds, only while the song is on its lead-in (DL-OWN-22, 04
	 *  TV-78): it plays from the intro's start and G-24 counts to this. Absent (or null) otherwise. */
	firstLineSec?: number | null;
	canKey: boolean;
	/** The turn is a room song ("Everyone's up", D-12 `forRoom`). */
	forRoom?: true;
	/** #5161: in its intro the singer is being called (T-03 "Calling"): no phone of theirs shows Start, so the song
	 *  plays at the end of the room's `callWaitSec`. Gone the moment a phone shows Start. */
	calling?: true;
}

export interface ReactionBurst {
	kind: CheerKind;
	/** NEW-01: the emoji, on an `emoji` burst only. */
	emoji?: string;
	by: PersonRef;
	at: string;
}

export interface Check {
	id: 'tv' | 'sound' | 'join' | 'make' | 'space' | 'screens' | 'test';
	name: string;
	state: 'ready' | 'not-ready' | 'needs-you' | 'checking';
	line: string;
	details?: string;
	fix?: {
		label: string;
		action: 'tv.pair' | 'sound.test' | 'sound.heard' | 'join.show-qr' | 'admin.ask' | 'screens.fix';
	};
	box: boolean;
	hiddenForRoom?: { by: PersonRef; at: string };
	/** D-14, DL-BLD-57: `by` asked; `admin` is the admin's display name, null when no admin login exists. */
	askedAdmin?: { by: PersonRef; at: string; admin: string | null };
	lastChecked: string;
}

export type { Screen } from './screens';

export interface PhasePending {
	to: Phase;
	askedAt: string;
	switchesAt: string;
	askedOf: PersonRef;
}

/** D-22: what `PUT /api/room/phase` and the pending answers return. */
export interface PhaseState {
	phase: Phase;
	mode: 'auto' | 'manual';
	lastCall: boolean;
	heldUntil?: string;
	pending?: Omit<PhasePending, 'askedOf'>;
}

export interface RoomView {
	id: string;
	/** D-20: this night's `nights.id`, new every night (a box keeps one `id` for good). The ops queue scopes by it. */
	nightId: string;
	code: string;
	name: string;
	phase: Phase;
	phaseSince: string;
	/** D-22 `PhaseState.mode`: `manual` once a phase is picked by hand, so C-07 shows "Auto paused". */
	phaseMode: 'auto' | 'manual';
	lastCall: boolean;
	settings: RoomSettings;
	host: HostState | null;
	cap: number;
	boxWarnings: { id: string; key: string }[];
	checks: Check[];
	featuredCrateId: string | null;
	/** #6231: a built-in shelf featured by hand, first on every phone's home; null is none. */
	featuredShelf: SeeAllShelfId | null;
	cratesRev: number;
	screens: Screen[];
	boxAdmin?: { firstName: string };
	started: boolean;
	/** DL-BLD-67: every phone sees a prompt is out, never whom it asks; that person's `MeView.phasePrompt` has it. */
	phasePending?: Omit<PhasePending, 'askedOf'> | null;
	/** D-23: set by `room.ended` while End the night's Undo is open; `room.patch { ended: null }` clears it. */
	ended?: EndedState | null;
	endAfter?: EndAfterState | null;
	/** #1535's Up for grabs while nothing waits (`queue:sync.upForGrabs`); absent or null is none to offer. */
	upForGrabs?: UpForGrab[] | null;
}

/** One Up for grabs song: `songId` is the song a `line.add` takes. */
export interface UpForGrab {
	songId: string;
	title: string;
	artist: string;
}

/** A song as a recap names it, inline (DL-BLD-39): a recap renders after the line and the song map are empty. */
export interface RecapSong {
	id: string;
	title: string;
	artist: string;
	signColour: SignColour;
	artId?: string;
}

/** One of your own songs tonight, newest first (D-17): `cheers` in people, `partner` the other singer of a duet. */
export interface MyPerformanceTonight {
	songId: string;
	song: RecapSong;
	cheers: number;
	partner?: PersonRef;
}

export interface MeView {
	singerId: string;
	personId?: string;
	name: string;
	slot: Slot;
	isHost: boolean;
	isAdmin: boolean;
	capabilities: Record<RoomControl, 'yes' | 'locked'>;
	/** This phone holds the person's `encore_device` cookie (D-34). */
	kept: boolean;
	/** The person has a login (D-34). */
	hasLogin: boolean;
	/** The login's username, present when `hasLogin` (G-32, DL-BLD-42). */
	username?: string;
	hostInvite?: MyHostInvite;
	/** #6237: your turn (`turnId`, yours or your joined duet's) starts once the song on stage (`afterTurnId`) ends: the
	 *  server's next playable turn, so a song still being made is not it. Its time left is `now`'s. Absent or null:
	 *  not so, and never while you sing the song on stage. */
	upAfter?: { turnId: string; afterTurnId: string } | null;
	/** D-22, DL-BLD-67: the phase prompt asking this person, so a reload rebuilds it; null on every other singer's
	 *  (a resume merges `me`), absent with no singer. */
	phasePrompt?: PhasePending | null;
	tonight: MyPerformanceTonight[];
	/** NEW-01: the person's last 4 different cheers, newest first; absent before their first. The phone seeds the rest
	 *  of its row with the built-ins. */
	recentCheers?: SentCheer[];
}

export interface RecapTotals {
	songs: number;
	singers: number;
	people: number;
	/** People, summed per song. */
	cheers: number;
	loud: {
		turnId: string;
		songId: string;
		song: RecapSong;
		singer: PersonRef;
		partner?: PersonRef;
		cheers: number;
	} | null;
	duets: { songId: string; song: RecapSong; singer: PersonRef; partner: PersonRef; cheers: number }[];
	firsts: PersonRef[];
	/** People who opted out are counted, never named. */
	privateCount: number;
}

export type TvStatus = 'ok' | 'reconnecting' | 'none';

/** How a key the singer sets is heard (#5645). `live`: the TV re-pitches as it plays, mid-song too. `made`: the TV
 *  can't, but a worker makes the key ahead, so On deck's key is heard from the song's start. `off`: neither. */
export type KeyChange = 'live' | 'made' | 'off';

/** NEW-08: one person's cheers for the song so far, each op's `n` counted; `at` is their newest. */
export interface CheerSender {
	by: PersonRef;
	firstName: string;
	n: number;
	at: string;
}

export interface Cheers {
	people: number;
	cheering: string[];
	/** The newest reaction bursts, oldest first, at most 8. */
	recent: ReactionBurst[];
	/** NEW-08: the song's cheers so far, every `n` counted, as of the server's last once-a-second count. */
	total?: number;
	/** NEW-08: `total` by kind; every emoji counts as `emoji`. */
	kinds?: Partial<Record<CheerKind, number>>;
	/** NEW-08: `total` by person, newest last (the TV's combos). */
	senders?: CheerSender[];
}

/** The cheers a phone is sent (#4308): its bursts without `by`, which only the TV's lane reads (`roomReactionOf`
 *  takes `kind` and `at`), and no one's own count. */
export interface PhoneCheers extends Omit<Cheers, 'recent' | 'senders'> {
	recent: Pick<ReactionBurst, 'kind' | 'at'>[];
}

/** The room as the server builds it; a phone is sent it as a `PhoneRoom`. */
export interface RoomSnapshot<C extends PhoneCheers = Cheers> {
	room: RoomView;
	me: MeView;
	people: Person[];
	/** Queued turns in line order. */
	turns: Turn[];
	now: Now | null;
	/** Every song referenced above, and only those. */
	songs: Song[];
	cheers: C;
	/** `canKey` (D-37 `tv:caps`, #5645): can the room's TV change the key live? `keyChange`: how a key the singer sets is
	 *  heard (`KeyChange`). Every phone Key control reads them, with or without a song on stage. Absent is yes and live. */
	tv: { status: TvStatus; canKey?: boolean; keyChange?: KeyChange };
	recap: RecapTotals;
}

/** The room a phone is sent (#4308). */
export type PhoneRoom = RoomSnapshot<PhoneCheers>;

export type Delta =
	| { type: 'turn.upsert'; turn: Turn }
	| { type: 'turn.remove'; id: string }
	| { type: 'line.order'; ids: string[] }
	| { type: 'person.upsert'; person: Person }
	| { type: 'person.remove'; id: string }
	| { type: 'song.upsert'; song: Song }
	| { type: 'playback'; now: Now | null }
	| ({ type: 'cheers' } & PhoneCheers)
	| { type: 'room.patch'; patch: Partial<RoomView> }
	| { type: 'me.patch'; patch: Partial<MeView> }
	| { type: 'tv.status'; status: TvStatus; canKey?: boolean; keyChange?: KeyChange }
	| { type: 'recap'; recap: RecapTotals }
	| { type: 'turn.you-up'; turnId: string }
	| { type: 'room.removed-you'; by: PersonRef }
	| ({ type: 'room.ended' } & EndedState)
	| TvDelta;

/** The TV channel's deltas (D-21): one per TvSnapshot part, each the part's whole new value; `tv.patch` carries the
 *  rest, and `drop` the optional parts that went away. */
export type TvDelta =
	| { type: 'tv.scene'; scene: TvScene; payload: TvScenePayload }
	| { type: 'tv.line'; line: TvSnapshot['line']; nextUp: TvTurn | null }
	| { type: 'tv.here'; here: TvSnapshot['here'] }
	| { type: 'tv.now'; now: TvSnapshot['now'] }
	| { type: 'tv.notice'; notices: TvNotice[] }
	/** D-06: the phones' own `cheers` delta, whole; `people: 0` with nobody cheering. */
	| ({ type: 'cheers' } & Cheers)
	| { type: 'tv.ideas'; ideas?: TvIdea[]; ticker?: TvTicker[]; featuredCrate?: TvFeaturedCrate | null }
	/** D-47: this screen's own state, whole. (On a phone's channel `tv.status` is the room's TV seat instead.) */
	| { type: 'tv.status'; screen: TvScreenState }
	| { type: 'room.patch'; patch: { settings: RoomSettings } }
	/** D-48: this screen's effective extras map, whole (`TvSnapshot.extras`). */
	| { type: 'tv.extras'; extras: TvSnapshot['extras'] }
	| { type: 'tv.patch'; patch: Partial<TvSnapshot>; drop?: (keyof TvSnapshot)[] };

export type TvScene =
	| 'attract'
	| 'waiting'
	| 'lobby'
	| 'intro'
	| 'singing'
	| 'making'
	| 'test'
	| 'phase'
	| 'featured'
	| 'so-far'
	| 'finale'
	| 'tap-for-sound';

export interface TvNotice {
	id: string;
	/** A room action, or `fail.tv` (D-11): the song on stage couldn't play, `by` its singer (T-06's band). */
	key: NoticeWireKey | 'fail.tv';
	by?: PersonRef;
	what?: string;
	/** `{b}` (SHARED TVS-18): the first name of the person it was done to, as `RoomNotice.name`. */
	name?: string;
	at: string;
	expiresAt: string;
}

// shortcut: 03 names TvTurn and TvTicker without fields; these are the minimum the TV line and ticker need,
// to be completed by D-47.
export interface TvTurn {
	id: string;
	singer: PersonRef;
	partner: PersonRef | null;
	songId: string;
	place: number | null;
	/** The turn's fair round, as `Turn.round` (#5675: T-02/T-13 round markers). */
	round: Turn['round'];
	lastSong?: boolean;
	/** T-02's song line and line rows (SHARED LineRow); absent when the song isn't in the room's list. */
	song?: { title: string; artist: string };
	/** T-02/T-13 rows: "Picking another song" (D-11) or the quiet "On hold" tag (D-12); absent is waiting. */
	status?: 'picking' | 'held';
	/** T-02's Open duet card (D-07): someone asked anyone to sing with them. */
	openDuet?: boolean;
}
/** T-02's ticker (R4C-06, #3855): the night's true facts, one at a time; a fact with no data is not sent. */
export type TvTicker =
	| { key: 'loudest'; songId: string; title: string; cheers: number }
	| { key: 'newest'; by: PersonRef }
	| { key: 'last'; songId: string; title: string };

/** D-47: what a screen is told about itself, whole on every `tv.status` (the TV never merges a half state). */
export interface TvScreenState {
	id: string;
	role: 'main' | 'board' | 'words';
	/** A full-stage screen that isn't the room's TV, or not yet known to be (no socket): it plays nothing, makes no
	 *  audio graph and sends no playhead (the seat rule, docs/SERVER.md#the-tv-seat). Absent on the room's TV. */
	copy?: true;
	status: 'ok' | 'removed' | 'too-many';
	/** Host-given name (D-41); null until named. T-13's copy chip. */
	name: string | null;
	/** Who took it out. Only on `status: 'removed'`; never "the host" (R4C-15). */
	removedBy?: PersonRef;
	/** How many screens this box allows at once: `ENCORE_MAX_SCREENS`, default 4, 0 = no cap. T-15 "{n} screens". */
	limit: number;
	/** Mirrors the TV's own `tv:audio` report, so phones can see it (D-13 check `sound`). */
	audioBlocked: boolean;
	/** A reload asked for while this screen was away. Delivered once, then cleared. */
	pendingReload?: TvReload;
}

/** `event tv.reload` (D-28, D-47): who asked a screen to reload, and when. */
export interface TvReload {
	id: string;
	at: string;
	by: PersonRef;
}

/** T-02 "Nice one, {who}" and the skipped band's cause. */
export interface TvLastSong {
	turnId: string;
	songId: string;
	singer: PersonRef;
	partner?: PersonRef;
	/** True: no "Nice one" (R4C-11). */
	skipped: boolean;
	endedAt: string;
	/** NEW-08: the song's cheer total, for Between's burst; absent with none. */
	cheers?: number;
}

/** T-05 step rows. `job` is the key the TV maps to its own copy; `name` is the server's label for a step it has none for. */
export interface TvMaking {
	songId: string;
	/** The song's own words for T-05's song line ("Livin' on a Prayer - Bon Jovi"); the TV snapshot has no song map. */
	title: string;
	artist: string;
	for: PersonRef;
	/** A duet turn's other singer: the chip shows both, the hero names both. */
	partner?: PersonRef;
	steps: { job: JobType; name: string; state: 'done' | 'working' | 'next' | 'failed' }[];
	pct: number;
	/** #5160: the song's `Turn.readyMin`, the same wait the singer's phone reads. Absent when the box can't tell, or
	 *  once `overdue`. */
	readyMin?: number;
	/** Past its estimate (a running step's `etaSec` < 0, or a queued song's promise, #5160): T-05 then says what the
	 *  singer's phone does. */
	overdue?: true;
}

export type TvRecapCardKind = 'songs' | 'loud' | 'duet' | 'firsts' | 'cheers' | 'thanks';

/** Everything a scene needs that is a time or a fact, never a TV guess: a reload mid-hold resumes at the right second. */
export type TvScenePayload =
	| { scene: 'intro'; introEndsAt: string }
	| { scene: 'singing' }
	| { scene: 'lobby'; last?: TvLastSong }
	| { scene: 'making'; making: TvMaking }
	| { scene: 'featured'; endsAt: string }
	| { scene: 'so-far'; endsAt: string }
	| { scene: 'finale'; reelStartedAt: string; cards: TvRecapCardKind[] }
	| { scene: 'phase'; endsAt: string; from: Phase; to: Phase }
	| { scene: 'attract' | 'waiting' | 'test' | 'tap-for-sound' };

/** T-10 kicker "Tonight's crate, picked by {by}". */
export interface TvFeaturedCrate {
	id: string;
	name: string;
	/** Exactly the ready ones the server chose, at most 3. */
	songs: Song[];
	/** Who featured it (`rooms.featured_by`), else the crate's maker, else absent. */
	by?: PersonRef;
}

/** Server constants carried in the snapshot, so the TV never hard-codes a hold. */
export interface TvTimings {
	noticeMs: number;
	bandMs: number;
	featuredMs: number;
	soFarMs: number;
	phaseMs: number;
	reelCardMs: number;
}

/** A lyric document as the TV reads it for one turn (T-04, T-14): each line's duet part is stamped per request. */
export interface LyricDoc {
	songId: string;
	version: number;
	lines: LyricLine[];
}
export interface LyricLine {
	startMs: number;
	endMs: number;
	text: string;
	words: { startMs: number; endMs: number; text: string }[];
	/** From `derive.ts parts(turn)`: 'a' = singer, 'b' = partner, 'both'; null for a solo turn. */
	part: 'a' | 'b' | 'both' | null;
	/** The line's reading in Latin letters (proposal 46), when the lyrics carry one. Display-only. */
	romanization?: string;
	/** Each word's `[start, end)` slice of `romanization`, so the reading fills with the words (#5492). Display-only. */
	readings?: [number, number][];
	/** The line's English (proposal 49), when the lyrics carry one. Display-only. */
	translation?: string;
}

/** Why T-02 offers an idea, the key of its first line (`tv.idea.why.*`, T-02 section 3). Up for grabs picks only the
 *  songs this room has sung most (`upForGrabs`), so that is the one reason the server has today. */
export type TvIdeaWhy = 'roomLoves';

/** A T-02 idea: the song, and why it is there. */
export type TvIdea = Song & { why: TvIdeaWhy };

export interface TvSnapshot {
	screen: TvScreenState;
	room: {
		code: string;
		previousCode?: string;
		/** All three null when the box knows no home-network address (TVS-52, DL-BLD-170). */
		qrSvg: string | null;
		joinUrl: string | null;
		address: string | null;
		phase: Phase;
		lastCall: boolean;
		started: boolean;
		full: boolean;
		cap: number;
		/** D-39 "One more song, then end": the turn the night ends after, which carries `lastSong`. */
		endAfterTurnId?: string | null;
		/** The TV look is the room's (D-44): the TV keeps no copy, and reads each `room.patch { settings }`. */
		settings: RoomSettings;
	};
	scene: TvScene;
	scenePayload: TvScenePayload;
	timings: TvTimings;
	here: { count: number; newest: PersonRef[]; host?: { by: PersonRef; locks: RoomControl[] } };
	/** Only people the TV shows. */
	people: Record<string, { firstName: string; slot: Slot }>;
	/** The first 6 waiting turns in play order, later rounds included, each with its `round` (#5675, DL-OWN-27), and how
	 *  many more wait after them. */
	line: { turns: TvTurn[]; more: number };
	now:
		| (Now & {
				lyricsUrl: string;
				/** `bakedKey` (#4514): the key the played file (`guideUrl`, else `stemsUrl`) was made in, absent for the
				 *  original files; the TV shifts live only by `keyShift - bakedKey`. Only the played file is made (#5645). */
				audio: { stemsUrl: string; guideUrl?: string; bakedKey?: number };
				beat?: BeatData;
				/** The song on stage, as `TvTurn.song` (T-04, T-09, T-13); absent when it isn't in the room's list. */
				song?: { title: string; artist: string };
		  })
		| null;
	nextUp: TvTurn | null;
	ideas: TvIdea[];
	ticker: TvTicker[];
	featuredCrate?: TvFeaturedCrate;
	notices: TvNotice[];
	boxWarnings: { id: string; key: string }[];
	recap?: RecapTotals;
	making?: TvMaking;
	extras: Partial<Record<TvExtraKey, boolean>>;
	/** The song on now's cheers (D-06), as the phones have them; absent with nobody cheering. Each burst's person is in
	 *  `people`. Sent as D-06's own `cheers` delta (T-04's lane). */
	cheers?: Cheers;
}

export type JobType = 'fetch' | 'stems' | 'align';
export type JobKind = JobType | 'stems-upgrade' | 'stems-remake' | 'align-remake' | 'shift';

export interface JobBrief {
	jobId: string;
	mediaId: string;
	title: string;
	kind: JobKind;
	status: 'running' | 'queued';
	workerId: string | null;
	stage: string | null;
	pct: number | null;
	since: string;
	for: PersonRef | null;
	forName?: string;
	finishesThenStops?: boolean;
	/** The song's one colour (#3964), as its `Song` wears it: `signColourOf(mediaId)`. */
	signColour: SignColour;
}

export interface WaitingJob extends JobBrief {
	why: 'no-worker' | 'busy' | 'model-missing' | 'held';
	whyText?: string;
}

export interface NeedsYouItem {
	id: string;
	level: 'no' | 'warn' | 'info';
	kind:
		| 'no-worker'
		| 'blocked'
		| 'worker-offline'
		| 'worker-offline-many'
		| 'model-missing'
		| 'storage-low'
		| 'plain-http'
		| 'failed-song'
		| 'ask'
		| 'reports'
		| 'tv-extra-off';
	checkId?: 'make' | 'space' | 'join';
	params: Record<string, string | number>;
	at: string;
	seen?: boolean;
}

/** A saved worker (D-15 B1), online or not. */
export interface Worker {
	id: string;
	name: string;
	/** `host` is the platform string, never the OS hostname (DL-OWN-09). `container`: the engine it runs in, false
	 *  when it runs directly (A-08's Runs in); absent when its worker never said. */
	machine: {
		host: string;
		platform: string;
		cpus: number | null;
		memGb: number | null;
		container?: 'docker' | 'podman' | false;
	};
	/** `fromEnv`: the worker's ENCORE_DEVICE picked it, not the worker itself (A-08's Device helper, #5202). */
	device: { kind: 'gpu' | 'cpu'; gpu?: string; gpuMemGb?: number; fromEnv?: true };
	status: 'working' | 'idle' | 'offline' | 'problem';
	lastSeen: string;
	now?: JobBrief;
	does: Record<JobType, boolean>;
	differs: number;
	problem?: string;
	version: string;
	/** Connected, and speaking an older wire revision than core's (`PROTOCOL`, #4134): it runs, but needs updating. */
	outdated?: true;
	/** What it reported it can run (D-15 B4), while it is connected and once its catalogue has landed. */
	catalogue?: WorkerCatalogue;
	/** The settings it resolved and sent in hello, while it is connected. */
	profile?: WorkerProfile;
	/** D-45: its last "Test this worker" run. shortcut: typed for the client; the server sends it once D-15 B8 lands. */
	lastTest?: LastTest;
}

export interface LastTest {
	at: string;
	ok: boolean;
	failedJob?: JobType;
	testId: string;
}

export interface AdminSnapshot {
	session: { until: string; via: 'key' | 'login'; name?: string };
	box: {
		version: string;
		joinUrl: string;
		https: boolean;
		adminName: string;
		/** A-07: the worker token's last 4 characters, never the token; null with none set up. */
		workerTokenTail: string | null;
		/** A-06: any song is Ready, so the box is past its First run (#5196). */
		songsMade: boolean;
	};
	workers: Worker[];
	blocked: JobType[];
	queue: { running: JobBrief[]; waiting: WaitingJob[] };
	needsYou: NeedsYouItem[];
	hidden: {
		checkId: 'make' | 'space' | 'join';
		by: PersonRef;
		byName: string;
		role: 'host' | 'admin';
		at: string;
	}[];
	storage: {
		capGb: number | null;
		usedGb: number;
		/** Null until the box has read its free space (#4991). */
		freeGb: number | null;
		songsRoom: number;
		diskFreeGb: number;
		stopGb: number;
		low: boolean;
	};
	failedToday: { attempts: number; newest: unknown[] };
	openReports: number;
	room: {
		id: string;
		code: string;
		name: string;
		here: number;
		cap: number;
		host: HostState | null;
		hostName?: string;
	} | null;
	/** D-48: the catalogue and the box's state, as A-25 reads them. */
	tvExtras: TvExtrasAdmin;
}

/** D-45: the admin channel's deltas. `admin.needs-you` always carries the whole list, in server order.
 *  shortcut: `admin.test` is typed here for the client and sent once D-15 B8 lands. */
export type AdminDelta =
	| { type: 'admin.worker'; worker: Worker }
	| { type: 'admin.worker-remove'; id: string }
	| { type: 'admin.queue'; queue: AdminSnapshot['queue'] }
	| { type: 'admin.needs-you'; items: NeedsYouItem[] }
	| {
			type: 'admin.test';
			testId: string;
			step: { job: JobType; state: 'running' | 'ok' | 'fail'; ms?: number; error?: string };
	  }
	| ({ type: 'admin.tv-extras' } & TvExtrasAdmin)
	| { type: 'admin.patch'; patch: Partial<Omit<AdminSnapshot, 'workers' | 'queue' | 'needsYou' | 'tvExtras'>> };
