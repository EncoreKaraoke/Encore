// The D-21 `TvSnapshot`: every TV screen rebuilt from one frame after a reload (TV-44), so nothing is TV-local. Built
// from the room as a TV sees it (`buildRoomSnapshot` with no viewer). Pure. Fields owned by later D-items carry their
// "not built yet" value, named per field. Relative imports only: server.ts reaches this.

import { qrShape, QUIET_ZONE } from '../../components/enc/qr/qr';
import {
	DEFAULT_ROOM_SETTINGS,
	effectiveGuideLevel,
	guidePath,
	playbackRef,
	type Media,
	type PersonRef,
	type UpForGrabsSong
} from '../../contract';
import type {
	RecapTotals,
	RoomSnapshot,
	Slot,
	Turn,
	TvFeaturedCrate,
	TvIdea,
	TvLastSong,
	TvMaking,
	TvNotice,
	TvScreenState,
	TvSnapshot,
	TvTicker,
	TvTimings,
	TvTurn
} from '../../contract/state';
import { ROOM_CONTROLS } from '../../contract/roles';
import { nextUpOf } from '../../party/derive';
import { joinAddressLabel } from '../../tv/join-address';
import { isUnreachableJoinOrigin } from '../loopback';
// Deep on purpose (still-listed in eslint-surfaces.mjs): Playwright imports this file under Node, and the realtime
// facade would load op-store's bun:sqlite with it.
import { firstNameOf } from '../realtime/room-snapshot';
import { lyricsUrlOf } from '../realtime/room-turns';
import { songOf } from '../songs/song-of';
import { scene, scenePayload, type PayloadFacts, type SceneInput } from './scene';
import { makingTurnOf, type MakingFacts } from './making';
import { playableMadeKey } from '../media/made-keys';
import { TV_NOTICE_MS } from './tv-notices';

/** D-47: the holds the TV shows, as server constants in the snapshot (OD-19 changes two numbers here). */
export const TV_TIMINGS: TvTimings = {
	noticeMs: TV_NOTICE_MS,
	bandMs: 5_000,
	featuredMs: 10_000,
	soFarMs: 10_000,
	phaseMs: 8_000,
	reelCardMs: 5_000
};

/** The first 6 turns; the TV's screens show fewer (ATV §5.1, R5). */
export const TV_LINE = 6;
/** Who's here: the 8 newest arrivals (04 §3). */
export const TV_NEWEST = 8;
/** Up for grabs: one of T-02's groups of three (`groupsOf`), as many as the phones are offered (`GRABS_SHOWN`). */
export const TV_IDEAS = 3;

export interface StageMedia {
	stemsUrl: string;
	guideUrl?: string;
	/** #4514: the key both files were made in; absent for the original files. */
	bakedKey?: number;
	/** Empty when the song has no lyrics. */
	lyricsUrl: string;
	/** The words' version (`lyricsVersionOf`): it moves with a lyrics fix, and with it the turn's lyrics URL. */
	lyricsVersion?: number;
}

export interface TvFacts {
	/** Wall clock, ms. */
	now: number;
	screen: TvScreenState;
	/** The featured crate as the TV shows it (`tv/featured.ts`); absent with none. */
	featuredCrate?: TvFeaturedCrate;
	/** What the scene's payload reads that the room does not hold yet (D-47). */
	payload?: Omit<PayloadFacts, 'phase' | 'recap'>;
	/** T-05: a song's step rows from its jobs, the box's wait for it and when its making failed; read only for the turn
	 *  T-05 would show (`makingTurnOf`). */
	making?: (songId: string) => MakingFacts;
	/** The address the QR opens, by IP (#1791). */
	joinOrigin: string;
	/** D-19: the code before the last rotation, while T-01 still shows it struck (`previousCodeOf`). */
	previousCode?: string;
	/** The address people type: the mDNS name once it resolves to that IP, else the origin (`typedOrigin`). */
	typed: (origin: string) => string;
	/** The files the stage plays for a song. */
	stage: (songId: string) => StageMedia;
	/** Tonight's singer by id, for a name the room's people no longer hold: someone the recap names whose phone has gone
	 *  (#5356). Absent: only the room's people are named. */
	named?: (singerId: string) => { displayName: string; slot: Slot } | undefined;
	/** The server-held notices still live, newest first (`tv-notices.ts`). */
	notices?: TvNotice[];
	/** T-02's Up for grabs: the songs the room is offered while nobody's queued (`media/up-for-grabs.ts`); absent is none. */
	ideas?: TvIdea[];
	/** D-48: the TV extras this screen renders, the effective map only (AR-47). */
	extras?: TvSnapshot['extras'];
	/** Scene facts today's room does not hold yet; each defaults to its "not built" value. */
	scene?: Partial<Pick<SceneInput, 'boxReady' | 'ended' | 'audioBlocked' | 'testing' | 'hold'>> & {
		introEndsAt?: number | null;
		/** The song on stage plays on (the hub's `isPlaying`): after End now, one with under 30 s left (#5355). A
		 *  fixture room's finale holds its last song as sung, so it leaves this out. */
		playing?: boolean;
	};
}

/** A song's `LyricDoc` version: its words, its edit and its shift, so a lyrics fix or a nudge moves it. The TV caches
 *  by (songId, version, turnId). Here, not in lyric-doc.ts, because server.ts reaches this file. */
export function lyricsVersionOf(m: Pick<Media, 'lyricsRef' | 'lyricsEditRev' | 'lyricsOffsetMs'>): number {
	const key = `${m.lyricsRef}:${m.lyricsEditRev ?? 0}:${m.lyricsOffsetMs ?? 0}`;
	let h = 5381;
	for (let i = 0; i < key.length; i++) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0;
	return h;
}

/** The URLs the stage plays: the instrumental, the guide mix when there is one, the lyrics. At `bakedKey` (the
 *  song's start key, `PlaybackState.bakedKey`) the files a worker made in that key, while they are still the song's. */
export function stageMediaOf(m: Media | undefined, bakedKey = 0): StageMedia {
	const made = playableMadeKey(m, bakedKey);
	const stems = made?.instrumental ?? (m ? playbackRef(m) : '');
	const guide = m ? guidePath(m) : { kind: 'none' as const };
	const mix = made?.guideMix ?? (guide.kind === 'mix' ? guide.ref : undefined);
	return {
		stemsUrl: stems ? `/media/${stems}` : '',
		...(mix && { guideUrl: `/media/${mix}` }),
		...(made && { bakedKey: made.key }),
		lyricsUrl: lyricsUrlOf(m) ?? '',
		...(m?.lyricsRef && { lyricsVersion: lyricsVersionOf(m) })
	};
}

/** T-02's ticker (R4C-06, #3855; the prototype's `ticker()`): the loudest song so far, the newest person in (with
 *  more than one here) and the last song unless it was skipped. Only true facts: one with no data is left out. */
export function tvTickerOf(
	loud: RecapTotals['loud'],
	newest: PersonRef | undefined,
	hereCount: number,
	last: TvLastSong | undefined,
	titleOf: (songId: string) => string | undefined
): TvTicker[] {
	const out: TvTicker[] = [];
	if (loud?.cheers) out.push({ key: 'loudest', songId: loud.songId, title: loud.song.title, cheers: loud.cheers });
	// Only the ref: `newest` may be the room's whole person, which the TV is never sent.
	if (newest && hereCount > 1) out.push({ key: 'newest', by: { singerId: newest.singerId } });
	const lastTitle = last && !last.skipped ? titleOf(last.songId) : undefined;
	if (last && lastTitle) out.push({ key: 'last', songId: last.songId, title: lastTitle });
	return out;
}

/** T-02's Up for grabs: the songs the phones' `queue:sync` offers (`grabsSource`, so the same pick), as the TV's
 *  songs, titled as the phones show them (`songDisplay`). A song gone from the catalog since the pick is left out.
 *  The pick is the songs this room has sung most, so each says the room loves it (#4302). */
export function tvIdeasOf(grabs: UpForGrabsSong[] | undefined, media: (id: string) => Media | undefined): TvIdea[] {
	return (grabs ?? []).flatMap((g) => {
		const m = media(g.mediaId);
		return m ? [{ ...songOf(m), title: g.title, artist: g.artist, why: 'roomLoves' as const }] : [];
	});
}

/** D-47: where the TV reads a turn's `LyricDoc` (routes/api/tv/turns/[turnId]/lyrics). `v`, the words' version, makes a
 *  lyrics fix a new URL, so T-04 reads it again mid-song; the route doesn't read it. */
export const tvLyricsUrl = (turnId: string, v?: number) =>
	`/api/tv/turns/${encodeURIComponent(turnId)}/lyrics${v === undefined ? '' : `?v=${v}`}`;

/** One `<svg>` with one `<path>` (T-04 §8): no per-module rects, and no QR library on the TV (AR-06). */
export function qrSvg(url: string): string {
	const { size, d } = qrShape(url);
	const side = size + 2 * QUIET_ZONE;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-QUIET_ZONE} ${-QUIET_ZONE} ${side} ${side}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
}

/** D-19: the old code while its `PREVIOUS_CODE_MS` (10 minutes) last, else nothing. */
export function previousCodeOf(
	state: { previousCode: string | null; previousCodeUntil: number | null },
	now: number
): string | undefined {
	return state.previousCode && (state.previousCodeUntil ?? 0) > now ? state.previousCode : undefined;
}

/** D-39 via D-47: the turn the night ends after carries `lastSong`, so T-02 and T-13 mark its row "Last song". The song
 *  and the row's state are T-02's line (SHARED LineRow). */
function tvTurn(t: Turn, endAfter: string | undefined, songs: RoomSnapshot['songs']): TvTurn {
	const song = songs.find((s) => s.id === t.songId);
	return {
		id: t.id,
		singer: t.singer,
		partner: t.partner,
		songId: t.songId,
		place: t.place,
		round: t.round,
		...(t.id === endAfter && { lastSong: true }),
		...(song && { song: { title: song.title, artist: song.artist } }),
		// T-05 §1 (#5005): a song that can't be made leaves its singer picking another, as one that failed on stage does.
		...((t.status === 'picking' || t.status === 'failed') && { status: 'picking' as const }),
		...(t.status === 'held' && { status: 'held' as const }),
		...(t.duet?.state === 'open' && { openDuet: true })
	};
}

export function buildTvSnapshot(room: RoomSnapshot, facts: TvFacts): TvSnapshot {
	const r = room.room;
	const now = room.now;
	const here = room.people.filter((p) => p.here);
	const newest = [...here].sort((a, b) => b.joinedAt.localeCompare(a.joinedAt)).slice(0, TV_NEWEST);

	// The whole waiting line in play order, later rounds included (#5675, DL-OWN-27): the room's turns come in line order,
	// then the stepped-out ones, which aren't waiting.
	const waiting = room.turns.filter((t) => t.id !== now?.turnId && !t.out);
	const next = nextUpOf(
		waiting.map((t) => t.id),
		new Map(waiting.map((t) => [t.id, t])),
		now,
		{ picking: true }
	);
	// The first waiting turn, the one the server plays next (#4498); T-04 says "Then again" when it's the song or someone
	// on stage now, never "nobody" (#4304, #4493).
	const nextTurn = next ? waiting.find((t) => t.id === next.turnId) : undefined;
	const endAfter = r.endAfter?.turnId;
	// After End now the line is only kept for the Undo: nobody is next, so T-04 says "Last song of the night" (#5768).
	const nextUp = nextTurn && !r.ended ? tvTurn(nextTurn, endAfter, room.songs) : null;
	const line = waiting.slice(0, TV_LINE).map((t) => tvTurn(t, endAfter, room.songs));
	const songOnStage = now ? room.songs.find((s) => s.id === now.songId) : undefined;
	const songOf = (id: string) => room.songs.find((s) => s.id === id);
	// T-05: who and what is being made, with its steps (D-47 `TvMaking`).
	const mt = facts.making
		? makingTurnOf<Pick<Turn, 'songId' | 'singer' | 'partner'>>(
				{ stage: now, front: waiting[0], stateOf: (id) => songOf(id)?.state },
				facts.making,
				facts.now
			)
		: null;
	const making: TvMaking | undefined = mt
		? {
				songId: mt.turn.songId,
				title: songOf(mt.turn.songId)?.title ?? '',
				artist: songOf(mt.turn.songId)?.artist ?? '',
				for: mt.turn.singer,
				...(mt.turn.partner && { partner: mt.turn.partner }),
				pct: 0,
				steps: mt.facts.steps,
				...(mt.facts.readyMin !== undefined && { readyMin: mt.facts.readyMin }),
				...(mt.facts.overdue && { overdue: true })
			}
		: undefined;

	const input: SceneInput = {
		now: facts.now,
		here: here.length,
		started: r.started,
		boxReady: facts.scene?.boxReady ?? true,
		// D-23: the finale plays through End the night's Undo window.
		ended: facts.scene?.ended ?? !!r.ended,
		audioBlocked: facts.scene?.audioBlocked ?? false,
		testing: facts.scene?.testing ?? false,
		stage: now
			? {
					introEndsAt: facts.scene?.introEndsAt ?? null,
					songReady: songOnStage?.state === 'ready',
					...(facts.scene?.playing && { playing: true }),
					intro: now.state === 'intro'
				}
			: null,
		hold: facts.scene?.hold ?? null,
		making: !now && !!making
	};
	const sceneOf = scene(input);
	const recap = sceneOf === 'so-far' || sceneOf === 'finale' ? room.recap : undefined;
	const makingShown = sceneOf === 'making' ? making : undefined;
	const last = facts.payload?.last;

	// D-06: the song's cheers, while it is on stage and someone cheered (the room's feed is empty with cheers off).
	const cheers = now && (room.cheers.people || room.cheers.recent.length) ? room.cheers : undefined;
	// Only the people the TV shows: who's here (newest), the stage, the line, next up, whom the recap names (never
	// anyone who opted out: recapOf() leaves them unnamed), who did each live notice (its chip, SHARED TVS-18), who
	// took this screen out (T-15 names them), who sent each cheer in flight (T-04's lane), and T-02's "Nice one".
	const refs: (PersonRef | null | undefined)[] = [
		facts.screen.removedBy,
		last?.singer,
		last?.partner,
		...(cheers?.recent ?? []).map((b) => b.by),
		...(facts.notices ?? []).map((n) => n.by),
		...(recap
			? [recap.loud?.singer, recap.loud?.partner, ...recap.duets.flatMap((d) => [d.singer, d.partner]), ...recap.firsts]
			: []),
		...newest,
		...[...line, ...(nextUp ? [nextUp] : [])].flatMap((t) => [t.singer, t.partner]),
		now?.singer,
		now?.partner,
		// T-04's band "Paused by {name}".
		now?.pausedBy,
		r.host?.by,
		// T-10's kicker "Picked by {name}" (#4951): whoever featured the crate, else its maker.
		facts.featuredCrate?.by
	];
	const shown = new Set(refs.filter((p): p is PersonRef => !!p).map((p) => p.singerId));
	const people: TvSnapshot['people'] = {};
	for (const p of room.people) if (shown.has(p.singerId)) people[p.singerId] = { firstName: p.firstName, slot: p.slot };
	// Tonight's singers whose phone has gone (left, or idle past the grace) are still named (#5356): leaving is not
	// opting out (T-12 §5).
	for (const id of shown) {
		const s = people[id] ? undefined : facts.named?.(id);
		if (s) people[id] = { firstName: firstNameOf(s.displayName), slot: s.slot };
	}

	// T-12: the reel starts when the night was ended (D-23), so a reload or a second TV shows the same card (TV-44); a
	// song that finished inside the window holds it until that song ended (#5355).
	const endedAt = r.ended ? Date.parse(r.ended.at) : undefined;
	const lastEnd = last ? Date.parse(last.endedAt) : undefined;
	const reelStartedAt =
		facts.payload?.reelStartedAt ??
		(endedAt !== undefined && lastEnd !== undefined ? Math.max(endedAt, lastEnd) : endedAt);
	const payload = scenePayload(sceneOf, input, {
		...facts.payload,
		...(reelStartedAt !== undefined && { reelStartedAt }),
		...(makingShown && { making: makingShown }),
		phase: r.phase,
		recap,
		named: (id) => id in people
	});

	// As the old /tv page builds it (D-33): `/join/{code}`, or `/join` with no code.
	const joinUrl = r.code ? `${facts.joinOrigin}/join/${encodeURIComponent(r.code)}` : `${facts.joinOrigin}/join`;
	// #5273: a loopback-only address goes nowhere on a phone, so no QR and no address; TvQr says it can't show a code.
	const joinable = !isUnreachableJoinOrigin(facts.joinOrigin);
	const media = now ? facts.stage(now.songId) : null;
	return {
		screen: facts.screen,
		room: {
			code: r.code,
			...(facts.previousCode && { previousCode: facts.previousCode }),
			qrSvg: joinable ? qrSvg(joinUrl) : null,
			joinUrl: joinable ? joinUrl : null,
			// DL-BLD-87 (#3860): as people type it, no scheme (`joinAddressLabel`).
			address: joinable ? joinAddressLabel(facts.typed(facts.joinOrigin)) : null,
			phase: r.phase,
			// After End now this is the last song too, so T-04 says so (#5768).
			lastCall: r.lastCall || !!r.ended,
			started: r.started,
			// As a join is refused (`roomFull`, D-18): every held seat counts, away ones too, and a cap of 0 is none.
			full: r.cap > 0 && room.people.length >= r.cap,
			cap: r.cap,
			endAfterTurnId: r.endAfter?.turnId ?? null,
			settings: r.settings
		},
		scene: sceneOf,
		scenePayload: payload,
		timings: TV_TIMINGS,
		here: {
			count: here.length,
			newest: newest.map((p) => ({ singerId: p.singerId })),
			// Lock everything locks every control, `sound` with them, so the chip's "Everything locked" reads it so (#5743).
			...(r.host ? { host: { by: r.host.by, locks: r.host.all ? [...ROOM_CONTROLS] : r.host.locks } } : {})
		},
		people,
		line: { turns: line, more: Math.max(0, waiting.length - line.length) },
		now:
			now && media
				? {
						...now,
						// The old TV's rule: the turn's own guide level, else the room's default (null is "the default").
						// shortcut: the party fixtures predate `room.settings`; drop the fallback once they carry it.
						guideLevel: effectiveGuideLevel(now, (r.settings ?? DEFAULT_ROOM_SETTINGS).guideLevelDefault),
						// D-47: per turn, so each line carries its duet part for this turn.
						lyricsUrl: media.lyricsUrl ? tvLyricsUrl(now.turnId, media.lyricsVersion) : '',
						audio: {
							stemsUrl: media.stemsUrl,
							...(media.guideUrl ? { guideUrl: media.guideUrl } : {}),
							...(media.bakedKey ? { bakedKey: media.bakedKey } : {})
						},
						...(songOnStage && { song: { title: songOnStage.title, artist: songOnStage.artist } })
					}
				: null,
		nextUp,
		ideas: (facts.ideas ?? []).slice(0, TV_IDEAS),
		...(facts.featuredCrate && { featuredCrate: facts.featuredCrate }),
		ticker: tvTickerOf(
			room.recap?.loud ?? null,
			// #5279: "Newest here" invites someone in, so never one who has sung tonight; none such among the
			// `TV_NEWEST` newest arrivals, no item, even if an earlier arrival hasn't sung.
			newest.find((p) => p.sungTonight === 0),
			here.length,
			payload.scene === 'lobby' ? payload.last : undefined,
			(id) => songOf(id)?.title
		),
		notices: facts.notices ?? [],
		// Always a list: a fixture room may carry none (D-32), and T-02 reads it whole.
		boxWarnings: r.boxWarnings ?? [],
		...(recap ? { recap } : {}),
		...(makingShown && { making: makingShown }),
		// D-48: this screen's effective map (`TvExtras.effectiveFor`); none given is every extra off.
		extras: facts.extras ?? {},
		...(cheers && { cheers })
	};
}
