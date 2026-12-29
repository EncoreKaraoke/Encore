// The D-01 `RoomSnapshot` one socket sees, built from today's room state (03 D-01, ENC-API-002). Pure: the input is
// the viewer's already-redacted `queue:sync` (surprise.ts), so a hidden song is a stub here exactly as on the old
// wire. Fields owned by later D-items are filled with their "not built yet" value, named per field. The line's turns
// and `now` are `room-turns.ts`.
// Relative imports only: server.ts reaches this.

import {
	DEFAULT_GLOBAL_SETTINGS,
	DEFAULT_ROOM_SETTINGS,
	inLine,
	isWaiting,
	type PlaybackState,
	type QueueEntry,
	type ServerEvent
} from '../../contract';
import { toRoomSettings } from '../../contract/settings';
import type { SeeAllShelfId } from '../../contract/shelves';
import { fairRoundsOf } from '../../contract/queue/queue-order';
import { stageSingerIdsOf } from '../../contract/queue/rotation';
import {
	ROOM_CONTROLS,
	canRoom,
	type HostInvite,
	type HostState,
	type MyHostInvite,
	type RoomControl
} from '../../contract/roles';
import type { EndAfterState, EndedState } from '../../contract/night';
import { heldWithoutMaker } from '../songs/held';
import { songOf, withRange } from '../songs/song-of';
import type {
	BeatData,
	Check,
	Cheers,
	KeyChange,
	MeView,
	MyPerformanceTonight,
	Person,
	RecapTotals,
	RoomSettings,
	RoomSnapshot,
	RoomView,
	Slot,
	TvStatus
} from '../../contract/state';
import type { Screen } from '../../contract/screens';
import type { SentCheer } from '../../contract/ops';
import type { PhaseView } from './phases';
import { nowOf, placed, turnOf } from './room-turns';

export type Sync = Extract<ServerEvent, { type: 'queue:sync' }>;

/** The pending hand-over (D-40): `invite` goes on the host's own `host`, `mine` on the invitee's `me` (`to`). */
export interface Handover {
	invite?: HostInvite;
	to?: string;
	mine?: MyHostInvite;
}

/** Everything a snapshot reads beyond the line. Every fact is required, so one a caller forgets fails the typecheck
 *  instead of reading as a quiet default (#5852). */
export interface RoomFacts {
	roomId: string;
	code: string;
	/** Tonight's night (D-20, `NightLog.nightOf`). */
	nightId: string;
	/** The socket's singer; undefined for a TV or a spectator. */
	viewer: string | undefined;
	/** D-41: the room's screens. */
	screens: Screen[];
	/** The room's TV seat, as phones read it (`TvSeats.status`). */
	tvStatus: TvStatus;
	/** Wall clock, ms: the anchor for `Now.positionSec`, unless `positionAt` gives one. */
	now: number;
	/** When `positionSec` was true, if the TV's report of the song playing on set it (`AuthoritativeState.positionAt`);
	 *  null is now. */
	positionAt: number | null;
	/** `Now.headRev` (`AuthoritativeState.headRev`). */
	headRev: number;
	/** The song on now's cheers, counted in people (D-06, `realtime/cheers.ts`). */
	cheers: Cheers;
	/** When an away person's last socket closed (D-20); undefined while they hold one. */
	awaySince: (singerId: string) => number | undefined;
	/** Songs this singer finished tonight (D-20). */
	sungTonight: (singerId: string) => number;
	/** Most phones in the party, 0 = no cap (D-18). */
	cap: number;
	/** D-37: can the room's TV change the key (its `tv:caps`)? */
	canKey: boolean;
	/** #5645: a song's key went to a worker and came back unmade (`WorkerHub.keyUnmade`). */
	keyUnmade: (songId: string, key: number) => boolean;
	/** DL-OWN-22: the song on stage is on its lead-in (`leadInEndsAt`). */
	leadIn: boolean;
	/** #5161: the song on stage is calling its singer (`callingNow`). */
	calling: boolean;
	/** The room's opt-in host (D-02); null is no host. */
	host: HostState | null;
	handover: Handover;
	/** The night phase (D-22, `realtime/phases.ts`). */
	phase: PhaseView;
	/** The featured crate (D-09); null is none. */
	featuredCrateId: string | null;
	/** #6231: the built-in shelf featured by hand; null is none. */
	featuredShelf: SeeAllShelfId | null;
	/** D-42: the room's crate revision. */
	cratesRev: number;
	/** The box admin's name (`people.adminName()`, D-14's "Ask Ruth"); null when no login is an admin's. */
	boxAdmin: string | null;
	/** D-26: the song on stage's beat at this position (`realtime/beat.ts`); undefined until its record is read. */
	beat: (songId: string, positionSec: number) => BeatData | undefined;
	/** The setup checks as this viewer may see them (D-13), and the box problems among them. */
	checks: Check[];
	boxWarnings: RoomView['boxWarnings'];
	/** Tonight's recap (D-17, `nights/recap.ts`). */
	recap: RecapTotals;
	/** This singer's own songs tonight, from the same pass as `recap`. */
	tonight: (singerId: string) => MyPerformanceTonight[];
	/** NEW-01: this singer's person's recent cheers, newest first (`cheers.ts sentBy`). Absent reads as none. */
	sentCheers?: (singerId: string) => SentCheer[];
	/** End the night's open Undo window (D-23, `nights/night-end.ts`); null is a night still going. */
	ended: EndedState | null;
	/** D-34: the viewer's account fields for `me`; undefined leaves them unkept and with no login. */
	account: (singerId: string) => Pick<MeView, 'kept' | 'hasLogin' | 'personId' | 'username'> | undefined;
	/** D-39: has the party started (`nights/night-end.ts`)? */
	started: boolean;
	/** D-39 "One more song, then end"; null is none. */
	endAfter: EndAfterState | null;
	/** Did making this song fail, with no step queued again (`jobs.songFailed`)? */
	songFailed: (songId: string) => boolean;
	/** Is making this song past its estimate (`makingOverdue`, or a queued song's, #5160)? */
	songOverdue: (songId: string) => boolean;
	/** #5160: seconds until this song is made, waiting included (`WorkerHub.readyIn`); null is unknown. */
	songReadySec: (songId: string) => number | null;
	/** #6237: the turn that starts after the song on stage, and whose phones are told (`upAfterOf`); null is none. */
	upAfter: { turnId: string; afterTurnId: string; to: string[] } | null;
}

const iso = (ms: number) => new Date(ms).toISOString();

function settingsOf(room: Sync['settings']): RoomSettings {
	return toRoomSettings(
		{ ...DEFAULT_ROOM_SETTINGS, ...room?.room },
		room?.global?.maxProcessesPerSinger ?? DEFAULT_GLOBAL_SETTINGS.maxProcessesPerSinger
	);
}

/** The host as this viewer sees it: the pending invite is on the host's own sockets only (D-40). */
function hostFor(facts: RoomFacts): HostState | null {
	const host = facts.host;
	if (!host) return null;
	const invite = facts.handover.invite;
	if (facts.viewer === host.by.singerId) return invite ? { ...host, invite } : host;
	// #6222: anyone but the host sees only their own grants, so nobody learns whom the host trusts.
	const { grants, ...rest } = host;
	const mine = facts.viewer ? grants?.[facts.viewer] : undefined;
	return mine ? { ...rest, grants: { [facts.viewer!]: mine } } : rest;
}

function roomOf(sync: Sync, facts: RoomFacts): RoomView {
	const adminFirst = facts.boxAdmin?.trim().split(/\s+/)[0];
	return {
		id: facts.roomId,
		nightId: facts.nightId,
		code: facts.code,
		// shortcut: rooms have no name yet (no 03 §3 item adds `rooms.name`; D-35's `nights.place` falls back to copy).
		name: '',
		phase: facts.phase.phase,
		phaseSince: iso(facts.phase.since),
		phaseMode: facts.phase.mode,
		lastCall: facts.phase.lastCall,
		settings: settingsOf(sync.settings),
		host: hostFor(facts),
		cap: facts.cap,
		boxWarnings: facts.boxWarnings,
		checks: facts.checks,
		featuredCrateId: facts.featuredCrateId,
		featuredShelf: facts.featuredShelf,
		cratesRev: facts.cratesRev,
		...(adminFirst && { boxAdmin: { firstName: adminFirst } }),
		screens: facts.screens,
		started: facts.started,
		phasePending: pendingForRoom(facts.phase.pending),
		ended: facts.ended,
		endAfter: facts.endAfter,
		...(sync.upForGrabs?.length && {
			upForGrabs: sync.upForGrabs.map((s) => ({ songId: s.mediaId, title: s.title, artist: s.artist }))
		})
	};
}

/** DL-BLD-67: the room's copy of a phase prompt, without the person it asks. */
function pendingForRoom(p: PhaseView['pending']): RoomView['phasePending'] {
	return p ? { to: p.to, askedAt: p.askedAt, switchesAt: p.switchesAt } : null;
}

function meOf(sync: Sync, facts: RoomFacts): MeView {
	const viewer = facts.viewer;
	const singer = viewer ? sync.singers?.find((s) => s.id === viewer) : undefined;
	const tonight = singer ? facts.tonight(singer.id) : [];
	const me = meViewOf(singer, facts.host, facts.now, facts.handover, tonight);
	// #6237: the told phones' own "You're up after this", so a reconnect's snapshot has it again. Every singer gets the
	// key, null when not told: a resume merges `me`, so a missing key would keep the last one.
	const up = facts.upAfter;
	if (singer) me.upAfter = up?.to.includes(singer.id) ? { turnId: up.turnId, afterTurnId: up.afterTurnId } : null;
	// D-22: the asked person's own prompt, so a reload rebuilds it (DL-BLD-67); null for the others, as upAfter.
	const ask = facts.phase.pending;
	if (singer) me.phasePrompt = null;
	if (singer && ask?.askedOf.singerId === singer.id) me.phasePrompt = { ...ask };
	const sent = singer ? facts.sentCheers?.(singer.id) : undefined;
	if (sent?.length) me.recentCheers = sent;
	// D-34: a session's singer is kept when it is linked (Keep re-mints the session on the phone that kept it).
	const account = singer ? facts.account(singer.id) : undefined;
	return account ? { ...me, ...account } : me;
}

/** One singer's `me`, as the snapshot and `POST /api/join` both hand it out. No singer is a TV or spectator's. */
export function meViewOf(
	singer: { id: string; displayName: string; slot: Slot } | undefined,
	host: HostState | null,
	now: number,
	handover: Handover | undefined,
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

/** #5645: how the room hears a key. The TV's own answer first (`canKey`, already true when the TV gave none), then a
 *  worker that makes keys ahead (absent is yes, as `canMake`: "no info" keeps the controls on). */
export function keyChangeOf(canKey: boolean, canShift: boolean | undefined): KeyChange {
	return canKey ? 'live' : canShift !== false ? 'made' : 'off';
}

/** The whole room as one viewer sees it. `sync` must already be redacted for `facts.viewer`. */
export function buildRoomSnapshot(sync: Sync, playback: PlaybackState, facts: RoomFacts): RoomSnapshot {
	// D-12: with no maker in the room, a song still to be made is held, and so is every turn on it.
	const songs = new Map(
		(sync.media ?? []).map((m) => [
			m.id,
			heldWithoutMaker(
				withRange(
					m,
					songOf(m, () => facts.songFailed(m.id))
				),
				sync.canMake !== false
			)
		])
	);
	const settings = settingsOf(sync.settings);
	const queued = sync.entries.filter(isWaiting).sort((a, b) => a.rotationSeq - b.rotationSeq);
	const now = nowOf(sync, playback, songs, facts, settings.guideLevelDefault);
	const mediaOf = new Map((sync.media ?? []).map((m) => [m.id, m]));
	const turnFor = (e: QueueEntry, place: number) =>
		turnOf(
			e,
			place,
			facts.viewer,
			songs.get(e.mediaId),
			settings.guideLevelDefault,
			facts.songOverdue,
			facts.songReadySec,
			mediaOf.get(e.mediaId),
			facts.keyUnmade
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
				facts.awaySince(s.id),
				facts.sungTonight(s.id),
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
		tv: { status: facts.tvStatus, canKey: facts.canKey, keyChange: keyChangeOf(facts.canKey, sync.canShift) },
		recap: facts.recap
	};
}
