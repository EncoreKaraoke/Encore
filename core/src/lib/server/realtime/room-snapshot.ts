// The D-01 `RoomSnapshot` one socket sees, built from today's room state (03 D-01, ENC-API-002). Pure: the input is
// the viewer's already-redacted `queue:sync` (surprise.ts), so a hidden song is a stub here exactly as on the old
// wire. Fields owned by later D-items are filled with their "not built yet" value, named per field.
// Relative imports only: server.ts reaches this.

import {
	DEFAULT_ROOM_SETTINGS,
	effectiveGuideLevel,
	hasGuidingTrack,
	inLine,
	isWaiting,
	readyToSing,
	signColourOf,
	type Media,
	type PlaybackState,
	type QueueEntry,
	type ServerEvent
} from '../../contract';
import { toRoomSettings } from '../../contract/settings';
import { fairRoundsOf, ROUND_CAP } from '../../contract/queue/queue-order';
import { stageSingerIdsOf } from '../../contract/queue/rotation';
import {
	ROOM_CONTROLS,
	canRoom,
	type HostInvite,
	type HostState,
	type MyHostInvite,
	type PersonRef,
	type RoomControl
} from '../../contract/roles';
import type { EndAfterState, EndedState } from '../../contract/night';
import { turnRole } from './duet-op';
import { heldWithoutMaker } from '../songs/held';
import { firstLineSec } from './lead-in';
import { playableMadeKey } from '../media/made-keys';
import { readyMinutes } from '../jobs/eta';
import type {
	BeatData,
	Check,
	Cheers,
	KeyChange,
	MeView,
	MyPerformanceTonight,
	Now,
	Person,
	RecapTotals,
	RoomSettings,
	RoomSnapshot,
	RoomView,
	Slot,
	Song,
	TvStatus,
	Turn
} from '../../contract/state';
import type { Screen } from '../../contract/screens';
import { etasOf, recapOf } from '../../party/derive';
import type { PhaseView } from './phases';

export type Sync = Extract<ServerEvent, { type: 'queue:sync' }>;

export interface RoomFacts {
	roomId: string;
	code: string;
	/** Tonight's night (D-20, `NightLog.nightOf`); '' when not given. */
	nightId?: string;
	/** The socket's singer; undefined for a TV or a spectator. */
	viewer: string | undefined;
	/** D-41: the room's screens. */
	screens?: Screen[];
	/** The room's TV seat, as phones read it (`TvSeats.status`). */
	tvStatus: TvStatus;
	/** Wall clock, ms: the anchor for `Now.positionSec`, unless `positionAt` gives one. */
	now: number;
	/** When `positionSec` was true, if the TV's report of the song playing on set it (`AuthoritativeState.positionAt`);
	 *  absent or null is now. */
	positionAt?: number | null;
	/** `Now.headRev` (`AuthoritativeState.headRev`); absent leaves it off. */
	headRev?: number;
	/** The song on now's cheers, counted in people (D-06, `realtime/cheers.ts`). */
	cheers: Cheers;
	/** When an away person's last socket closed (D-20); undefined while they hold one. */
	awaySince?: (singerId: string) => number | undefined;
	/** Songs this singer finished tonight (D-20); 0 when not given. */
	sungTonight?: (singerId: string) => number;
	/** Most phones in the party, 0 = no cap (D-18); 20, the default, when not given. */
	cap?: number;
	/** D-37: can the room's TV change the key (its `tv:caps`)? Absent is yes. */
	canKey?: boolean;
	/** #5645: a song's key went to a worker and came back unmade (`WorkerHub.keyUnmade`); absent is no. */
	keyUnmade?: (songId: string, key: number) => boolean;
	/** DL-OWN-22: the song on stage is on its lead-in (`leadInEndsAt`); absent is no. */
	leadIn?: boolean;
	/** #5161: the song on stage is calling its singer (`callingNow`); absent is no. */
	calling?: boolean;
	/** The room's opt-in host (D-02); absent or null is no host. */
	host?: HostState | null;
	/** The pending hand-over (D-40): `invite` goes on the host's own `host`, `mine` on the invitee's `me` (`to`). */
	handover?: { invite?: HostInvite; to?: string; mine?: MyHostInvite };
	/** The night phase (D-22, `realtime/phases.ts`); absent reads as a cold room's default. */
	phase?: PhaseView;
	/** The featured crate (D-09); absent is none. */
	featuredCrateId?: string | null;
	/** D-42: the room's crate revision; absent is 0. */
	cratesRev?: number;
	/** The box admin's name (`people.adminName()`, D-14's "Ask Ruth"); absent or null when no login is an admin's. */
	boxAdmin?: string | null;
	/** D-26: the song on stage's beat at this position (`realtime/beat.ts`); absent until its record is read. */
	beat?: (songId: string, positionSec: number) => BeatData | undefined;
	/** The setup checks as this viewer may see them (D-13), and the box problems among them. */
	checks?: Check[];
	boxWarnings?: RoomView['boxWarnings'];
	/** Tonight's recap (D-17, `nights/recap.ts`); absent is nothing sung yet. */
	recap?: RecapTotals;
	/** This singer's own songs tonight, from the same pass as `recap`; absent is none. */
	tonight?: (singerId: string) => MyPerformanceTonight[];
	/** End the night's open Undo window (D-23, `nights/night-end.ts`); absent or null is a night still going. */
	ended?: EndedState | null;
	/** D-34: the viewer's account fields for `me`; absent leaves them unkept and with no login. */
	account?: (singerId: string) => Pick<MeView, 'kept' | 'hasLogin' | 'personId' | 'username'> | undefined;
	/** D-39: has the party started (`nights/night-end.ts`)? Absent reads as started. */
	started?: boolean;
	/** D-39 "One more song, then end"; absent or null is none. */
	endAfter?: EndAfterState | null;
	/** Did making this song fail, with no step queued again (`jobs.songFailed`)? Absent is no. */
	songFailed?: (songId: string) => boolean;
	/** Is making this song past its estimate (`makingOverdue`, or a queued song's, #5160)? Absent is no. */
	songOverdue?: (songId: string) => boolean;
	/** #5160: seconds until this song is made, waiting included (`WorkerHub.readyIn`); null or absent is unknown. */
	songReadySec?: (songId: string) => number | null;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** `failed`: did making it fail, with nothing queued again (`jobs.songFailed`)? Then it can't be made (`cant`, D-11);
 *  asked only of a song that isn't ready. `held` is the room's (D-12). */
export function songOf(m: Media, failed: () => boolean = () => false): Song {
	const song: Song = {
		id: m.id,
		title: m.title,
		artist: m.artist ?? '',
		durationSec: m.durationSec,
		// Rotation's own gate (#5494): stems alone is not ready, the lyrics step must settle too, or Play shows early.
		state: readyToSing(m) ? 'ready' : failed() ? 'cant' : 'prep',
		// shortcut: a duet SONG is one whose lyrics carry diarized parts, which Media does not hold yet; turns carry
		// their duet (D-07) regardless.
		duet: false,
		// The rule `play.guide` is gated on (#5781): a song separated before the guide mix has vocals but no guide.
		hasGuide: hasGuidingTrack(m),
		signColour: signColourOf(m.id)
	};
	return song;
}

function settingsOf(room: Sync['settings']): RoomSettings {
	return toRoomSettings({ ...DEFAULT_ROOM_SETTINGS, ...room?.room });
}

/** The host as this viewer sees it: the pending invite is on the host's own sockets only (D-40). */
function hostFor(facts: RoomFacts): HostState | null {
	const host = facts.host ?? null;
	const invite = facts.handover?.invite;
	return host && invite && facts.viewer === host.by.singerId ? { ...host, invite } : host;
}

function roomOf(sync: Sync, facts: RoomFacts): RoomView {
	const adminFirst = facts.boxAdmin?.trim().split(/\s+/)[0];
	return {
		id: facts.roomId,
		nightId: facts.nightId ?? '',
		code: facts.code,
		// shortcut: rooms have no name yet (no 03 §3 item adds `rooms.name`; D-35's `nights.place` falls back to copy).
		name: '',
		phase: facts.phase?.phase ?? 'warmup',
		phaseSince: iso(facts.phase?.since ?? 0),
		phaseMode: facts.phase?.mode ?? 'auto',
		lastCall: facts.phase?.lastCall ?? false,
		settings: settingsOf(sync.settings),
		host: hostFor(facts),
		cap: facts.cap ?? 20,
		boxWarnings: facts.boxWarnings ?? [],
		checks: facts.checks ?? [],
		featuredCrateId: facts.featuredCrateId ?? null,
		cratesRev: facts.cratesRev ?? 0,
		...(adminFirst && { boxAdmin: { firstName: adminFirst } }),
		screens: facts.screens ?? [],
		started: facts.started ?? true,
		phasePending: pendingForRoom(facts.phase?.pending),
		ended: facts.ended ?? null,
		endAfter: facts.endAfter ?? null,
		...(sync.upForGrabs?.length && {
			upForGrabs: sync.upForGrabs.map((s) => ({ songId: s.mediaId, title: s.title, artist: s.artist }))
		})
	};
}

/** DL-BLD-67: the room's copy of a phase prompt, without the person it asks. */
function pendingForRoom(p: PhaseView['pending'] | undefined): RoomView['phasePending'] {
	return p ? { to: p.to, askedAt: p.askedAt, switchesAt: p.switchesAt } : null;
}

function meOf(sync: Sync, facts: RoomFacts): MeView {
	const viewer = facts.viewer;
	const singer = viewer ? sync.singers?.find((s) => s.id === viewer) : undefined;
	const tonight = singer ? (facts.tonight?.(singer.id) ?? []) : [];
	const me = meViewOf(singer, facts.host ?? null, facts.now, facts.handover, tonight);
	// D-22: the asked person's own prompt, so a reload rebuilds it (DL-BLD-67).
	const ask = facts.phase?.pending;
	if (singer && ask?.askedOf.singerId === singer.id) me.phasePrompt = { ...ask };
	// D-34: a session's singer is kept when it is linked (Keep re-mints the session on the phone that kept it).
	const account = singer ? facts.account?.(singer.id) : undefined;
	return account ? { ...me, ...account } : me;
}

/** One singer's `me`, as the snapshot and `POST /api/join` both hand it out. No singer is a TV or spectator's. */
export function meViewOf(
	singer: { id: string; displayName: string; slot: Slot } | undefined,
	host: HostState | null,
	now: number,
	handover: RoomFacts['handover'],
	tonight: MyPerformanceTonight[] = []
): MeView {
	const room = { host };
	// The same canRoom() the server decides with (D-02), so a locked control reads as locked before it is tried.
	const capabilities = Object.fromEntries(
		ROOM_CONTROLS.map((c) => [c, canRoom({ singerId: singer?.id ?? '' }, room, c, now)])
	) as Record<RoomControl, 'yes' | 'locked'>;
	// shortcut: a TV or spectator has no seat; it gets an empty `me` until TvSnapshot (ENC-API-060).
	return {
		singerId: singer?.id ?? '',
		name: singer?.displayName ?? '',
		slot: singer?.slot ?? 1,
		isHost: !!singer && room.host?.by.singerId === singer.id,
		isAdmin: false,
		capabilities,
		kept: false,
		hasLogin: false,
		tonight,
		// D-40: a reload rebuilds C-25's sheet from this (AR-04).
		...(singer && handover?.to === singer.id && handover.mine && { hostInvite: handover.mine })
	};
}

/** The name a screen calls someone by: the first word of their display name. */
export const firstNameOf = (displayName: string): string => displayName.split(/\s+/)[0] ?? displayName;

function personOf(
	s: NonNullable<Sync['singers']>[number],
	here: boolean,
	away: boolean,
	awayAt: number | undefined,
	sungTonight: number,
	hostId: string | undefined
): Person {
	return {
		...(away && awayAt !== undefined && { awaySince: iso(awayAt) }),
		singerId: s.id,
		name: s.displayName,
		firstName: firstNameOf(s.displayName),
		slot: s.slot,
		here,
		away,
		isHost: s.id === hostId,
		joinedAt: iso(s.joinedAt),
		sungTonight
	};
}

/** The joined partner as a PersonRef, as the turn's singer is one; null for a solo or an ask not yet taken. */
function partnerOf(e: QueueEntry): PersonRef | null {
	return e.duet?.state === 'joined' && e.partnerId ? { singerId: e.partnerId } : null;
}

function turnOf(
	e: QueueEntry,
	place: number,
	viewer: string | undefined,
	song: Song | undefined,
	guide: number,
	overdue: (songId: string) => boolean,
	readySec: (songId: string) => number | null,
	media: Media | undefined,
	unmade: (songId: string, key: number) => boolean
): Turn {
	const making = song?.state === 'prep';
	const made = playableMadeKey(media, e.keyShift ?? 0);
	const cantMake = !made && !!e.keyShift && unmade(e.mediaId, e.keyShift);
	const late = making && overdue(e.mediaId);
	const sec = making && !late ? readySec(e.mediaId) : null;
	return {
		id: e.id,
		singer: { singerId: e.singerId },
		partner: partnerOf(e),
		duet: e.duet ? { ...e.duet } : null,
		songId: e.mediaId,
		status:
			e.status === 'picking'
				? 'picking'
				: song?.state === 'held'
					? 'held'
					: song?.state === 'cant'
						? 'failed'
						: song && song.state !== 'ready'
							? 'preparing'
							: 'queued',
		place,
		// D-25: filled from the whole line in buildRoomSnapshot (placed).
		etaMin: null,
		// The singer's and a JOINED partner's (D-07): an invite you have not answered is not yours yet.
		mine: !!viewer && turnRole(e, viewer) !== null,
		keyShift: e.keyShift ?? 0,
		...(made && { madeKey: made.key }),
		...(cantMake && { keyUnmade: true as const }),
		guideLevel: e.guideLevel ?? guide,
		guidePreset: e.guideLevel ?? null,
		ready: e.ready ?? false,
		retries: e.retries ?? 0,
		out: false,
		round: 1,
		...(e.surprise && viewer && e.singerId === viewer ? { surprise: true as const } : {}),
		...(e.forRoom && { forRoom: true as const }),
		...(late && { overdue: true as const }),
		...(sec != null && { readyMin: readyMinutes(sec) })
	};
}

function nowOf(
	sync: Sync,
	playback: PlaybackState,
	songs: Map<string, Song>,
	facts: RoomFacts,
	guide: number
): Now | null {
	const entry = sync.entries.find((e) => e.id === playback.currentEntryId);
	if (!entry) return null;
	const beat = facts.beat?.(entry.mediaId, playback.positionSec);
	const pausedBy = !playback.introUntil && !playback.isPlaying ? playback.pausedBy : null;
	const media = sync.media?.find((m) => m.id === entry.mediaId);
	return {
		...(beat && { beat }),
		turnId: entry.id,
		singer: { singerId: entry.singerId },
		partner: partnerOf(entry),
		// #5332 nit 16: an invite lives on into the intro, so its invitee can still answer it; as a turn's duet.
		...(entry.duet && { duet: { ...entry.duet } }),
		songId: entry.mediaId,
		// D-37: a song waiting for its singer's Start is in its intro.
		state: playback.introUntil ? 'intro' : playback.isPlaying ? 'playing' : 'paused',
		startedAt: playback.startedAt ? iso(playback.startedAt) : null,
		...(playback.introUntil && { introUntil: iso(playback.introUntil) }),
		// D-11: held for a failure's notice reads `paused` but is no pause, so the TV shows the notice (#5231).
		...(playback.heldUntilMs && { heldUntil: iso(playback.heldUntilMs) }),
		positionSec: playback.positionSec,
		positionAt: iso(facts.positionAt ?? facts.now),
		...(facts.headRev !== undefined && { headRev: facts.headRev }),
		durationSec: songs.get(entry.mediaId)?.durationSec ?? 0,
		keyShift: playback.keyShift,
		// #5645: the key the TV's file was made in, so a TV that can't shift live shows the key it really plays.
		...(playback.bakedKey && { bakedKey: playback.bakedKey }),
		// #5645: on a TV that can't shift live, the key set mid-song was tried and the box couldn't make it.
		...(facts.canKey === false &&
			playback.keyShift !== (playback.bakedKey ?? 0) &&
			facts.keyUnmade?.(entry.mediaId, playback.keyShift) && { keyUnmade: true as const }),
		// The level the TV plays (tv-snapshot.ts): the song's own, else the room's default. Raw, a song with no override
		// read as Off on the phone while the TV played the default guide (#3672).
		guideLevel: effectiveGuideLevel(playback, guide),
		// D-37: the same alignment document the TV fetches (D-21, `stageMediaOf`), on the same origin; null = no lyrics.
		lyricsUrl: lyricsUrlOf(media),
		// DL-OWN-22: G-24 counts to it on the lead-in path (03 D-37 Intro timing), and only there: after a Restart the TV
		// is on T-04, so the phone sings too. Sent only then, the count's `now` stays one while the lyrics warm.
		...(facts.leadIn && { firstLineSec: firstLineSec(media) }),
		// The room's TV says whether it can re-pitch (`tv:caps`); until it says, it can (today's TVs try, and fall back).
		canKey: facts.canKey ?? true,
		// D-05: only while it is paused (T-06's band, G-24's tag).
		...(pausedBy && { pausedBy: { singerId: pausedBy } }),
		// #5674: who set the key or guide, for the singer's toast and "Sam changed this.".
		...(playback.keyBy && { keyBy: { singerId: playback.keyBy } }),
		...(playback.guideBy && { guideBy: { singerId: playback.guideBy } }),
		...(entry.forRoom && { forRoom: true as const }),
		...(facts.calling && { calling: true as const })
	};
}

/** #5645: how the room hears a key. The TV's own answer first (absent is yes, as `canKey`), then a worker that makes
 *  keys ahead (absent is yes, as `canMake`: "no info" keeps the controls on). */
export function keyChangeOf(canKey: boolean | undefined, canShift: boolean | undefined): KeyChange {
	return canKey !== false ? 'live' : canShift !== false ? 'made' : 'off';
}

/** The URL the stage reads a song's words from, or null when it has none. */
export const lyricsUrlOf = (m: Pick<Media, 'lyricsRef'> | undefined): string | null =>
	m?.lyricsRef ? `/media/${m.lyricsRef}` : null;

/** D-25: each waiting turn's round, its place, and its minutes to start through the shared `etaOf`, all in one pass
 *  (`etasOf`, #4244). `rounds` is the line's `fairRoundsOf`, capped at 5 here (#5675: the round the insert and G-20's
 *  markers use, so the stage singer's next song is round 2). `place` keeps its own count, null after the singer's first
 *  waiting turn, so Everyone and Waiting read as before. A turn's numbers depend only on the turns ahead of it, so a
 *  reorder changes the moved range's turns and nobody else's. */
export function placed(line: Turn[], songs: Map<string, Song>, now: Now | null, rounds: readonly number[]): Turn[] {
	const order = { lineOrder: line.map((t) => t.id), turns: new Map(line.map((t) => [t.id, t])), songs, now };
	const etas = etasOf(order);
	const seen = new Map<string, number>();
	return line.map((t, i) => {
		const k = (seen.get(t.singer.singerId) ?? 0) + 1;
		seen.set(t.singer.singerId, k);
		const round = Math.min(rounds[i]!, ROUND_CAP) as Turn['round'];
		return { ...t, round, place: k > 1 || t.out ? null : t.place, etaMin: etas[i]! };
	});
}

/** The whole room as one viewer sees it. `sync` must already be redacted for `facts.viewer`. */
export function buildRoomSnapshot(sync: Sync, playback: PlaybackState, facts: RoomFacts): RoomSnapshot {
	// D-12: with no maker in the room, a song still to be made is held, and so is every turn on it.
	const songs = new Map(
		(sync.media ?? []).map((m) => [
			m.id,
			heldWithoutMaker(
				songOf(m, () => facts.songFailed?.(m.id) ?? false),
				sync.canMake !== false
			)
		])
	);
	const settings = settingsOf(sync.settings);
	const queued = sync.entries.filter(isWaiting).sort((a, b) => a.rotationSeq - b.rotationSeq);
	const now = nowOf(sync, playback, songs, facts, settings.guideLevelDefault);
	const overdue = (id: string) => facts.songOverdue?.(id) ?? false;
	const readySec = (id: string) => facts.songReadySec?.(id) ?? null;
	const unmade = (id: string, key: number) => facts.keyUnmade?.(id, key) ?? false;
	const mediaOf = new Map((sync.media ?? []).map((m) => [m.id, m]));
	const turnFor = (e: QueueEntry, place: number) =>
		turnOf(
			e,
			place,
			facts.viewer,
			songs.get(e.mediaId),
			settings.guideLevelDefault,
			overdue,
			readySec,
			mediaOf.get(e.mediaId),
			unmade
		);
	const line = queued.filter(inLine);
	const turns = [
		...placed(
			line.map((e, i) => turnFor(e, i + 1)),
			songs,
			now,
			fairRoundsOf(line, { stageSingerIds: stageSingerIdsOf(sync.entries) })
		),
		// D-37: a stepped-out turn keeps its row, song and prefs, with no place or time, after the line.
		...queued.filter((e) => !inLine(e)).map((e) => ({ ...turnFor(e, 0), place: null, out: true }))
	];
	const here = new Set(sync.online ?? []);
	const away = new Set(sync.away ?? []);
	const people = (sync.singers ?? [])
		.filter((s) => here.has(s.id) || away.has(s.id))
		.map((s) =>
			personOf(
				s,
				here.has(s.id),
				away.has(s.id),
				facts.awaySince?.(s.id),
				facts.sungTonight?.(s.id) ?? 0,
				facts.host?.by.singerId
			)
		);
	// Every song a turn or the stage names, and only those (03 D-01).
	const named = new Set([...turns.map((t) => t.songId), ...(now ? [now.songId] : [])]);
	return {
		room: roomOf(sync, facts),
		me: meOf(sync, facts),
		people,
		turns,
		now,
		songs: [...songs.values()].filter((s) => named.has(s.id)),
		cheers: facts.cheers,
		// D-37: the same answer as `now.canKey`, sent with nobody on stage too, so On deck knows it (#5645).
		tv: { status: facts.tvStatus, canKey: facts.canKey ?? true, keyChange: keyChangeOf(facts.canKey, sync.canShift) },
		recap: facts.recap ?? recapOf([], people.length, () => [])
	};
}
