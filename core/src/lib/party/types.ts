// The shared view types every surface's components receive (01 §4.2, 02 §7, DL-BLD-11). Types only. The wire
// types they are built from are re-exported from the contract (03 §1), so a component imports from here alone.

import type { Check, Now, Slot, SongState, TurnStatus, TvNotice, TvTurn } from '$lib/contract';

export type {
	ApiError,
	ApiOk,
	BeatData,
	Check,
	ClientFrame,
	Delta,
	ErrorCode,
	HostState,
	MeView,
	MyPerformanceTonight,
	Now,
	Person,
	PersonRef,
	Phase,
	ReactionBurst,
	RecapSong,
	RecapTotals,
	RoomControl,
	RoomEvent,
	RoomNotice,
	RoomOp,
	PhoneRoom,
	RoomSnapshot,
	RoomView,
	Screen,
	ServerFrame,
	Slot,
	Song,
	SongState,
	Turn,
	TurnStatus,
	TvNotice,
	TvScene,
	TvSnapshot,
	TvTicker,
	TvTurn,
	UndoToken
} from '$lib/contract';

export type PersonId = string;
export type SongId = string;
export type TurnId = string;

/** What a control is to me: mine to use, locked by the host, waiting on the network, or not offered at all. */
export type Capability = 'yes' | 'locked' | 'offline' | 'none';

/** C-10, C-11; from `Person` (03 D-20). `id` is the person's singer id. */
export interface PersonView {
	id: PersonId;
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

/** 03 D-41. No screen imports it yet; types.test.ts type-checks it through a probe file knip can't see.
 *  @knipignore */
export interface ScreenView {
	id: string;
	name: string;
	main: boolean;
	shows: 'all' | 'board' | 'words';
	sync: 'ok' | 'behind' | 'syncing';
	behindSec?: number;
	status: 'ok' | 'reconnecting' | 'not-connected' | 'removed';
	removedBy?: PersonView | null;
	joinedAt: string;
}

/** A C15 tag on a song row or tile: icon + at most 18 characters. */
export interface TagView {
	label: string;
	variant: 'neutral' | 'warn' | 'no' | 'ok' | 'info' | 'host';
	icon?: string;
	/** Tag's `spoken`: the long form a screen reader hears (R5-13). */
	spoken?: string;
	/** Tag's `short`: the label a narrow song row shows in its place, so it never cuts ("Sung 6×"). */
	short?: string;
}

export interface SongView {
	id: SongId;
	title: string;
	artist: string;
	year?: number;
	durationSec: number;
	state: SongState;
	duet: boolean;
	signColour: 'pink' | 'cyan' | 'orange' | 'lilac';
	tags: TagView[];
	/** An online hit, not on the box yet (G-06's Not ready yet): its art is unlit with a cloud (app.js `art`). */
	online?: true;
	/** The cover URL where the wire carries one (`Song.art`); absent draws the groove. */
	art?: string;
	/** `Song.makeMin` where the wire carries one: Add's name says it too (#5160). */
	makeMin?: number;
}

/** A row with no singer: playlist and crate items (C-13, G-13). */
export interface ListItemView {
	id: string;
	place: number;
	song: SongView;
}

export interface TurnView {
	id: TurnId;
	place: number | null;
	singer: PersonView;
	partner: PersonView | null;
	song: SongView;
	status: TurnStatus;
	mine: boolean;
	etaMin: number | null;
	/** A room song (D-12 `forRoom`): the row's Everyone tag. */
	forRoom?: true;
}

/** The song on stage as C1 and C11 read it: `Now` (03 D-05) with its people and song resolved. */
export interface NowView {
	turnId: TurnId;
	singer: PersonView;
	partner: PersonView | null;
	song: SongView;
	state: Now['state'];
	startedAt: string | null;
	positionSec: number;
	/** Server time anchor for `positionSec`. */
	positionAt: string;
	durationSec: number;
	pausedBy?: PersonView;
	keyShift: number;
	guideLevel: number | null;
	beat?: Now['beat'];
	lyricsUrl: string | null;
	canKey: boolean;
	/** A room song (D-12 `forRoom`, "Everyone's up"): the row's Everyone tag, on stage. */
	forRoom?: true;
}

/** C1 `NowBarProps.me`, from `myStatusOf()`. 'out' = picks kept but no turn waiting. */
export interface MyStatus {
	kind: 'browsing' | 'in-line' | 'next' | 'singing' | 'out';
	place?: number;
	etaMin?: number;
	leftSec?: number;
	/** Your next turn's song can't be made (`failed`, D-11) or is waiting for a maker (`held`, D-12). */
	problem?: 'failed' | 'held';
	/** You're next and said I'm ready (G-23). */
	ready?: true;
}

/** C12, built from the wire `Check` (03 D-13) by H-04's `toView()`; components never re-derive its strings. */
export interface CheckView {
	id: Check['id'];
	/** The outcome, at most 28 characters ("Phones can join"). */
	name: string;
	state: Check['state'];
	line: string;
	details?: string;
	/** `href`: a navigation, not a server action (a dropped TV's Open Screens, an admin's Open in Admin). */
	fix?: { label: string; action: string; href?: string };
	askedAdmin?: { by: string; at: string };
	hiddenFor?: 'me' | 'room';
	lastChecked?: string;
}

/** C13 / C-24: who locked a control, and when a quiet host's locks lift. `null` where taken = not locked. */
export interface LockView {
	by: PersonView;
	away?: { opensInMin: number };
}

/** A TV line row (T-02, T-13): `TvTurn` (03 D-21, D-47) with its people and song resolved. */
export interface TvTurnView {
	id: TvTurn['id'];
	singer: PersonView;
	partner: PersonView | null;
	song: SongView;
	place: number | null;
	lastSong?: boolean;
	/** Its song failed and its singer is picking another (D-11): T-04 says "Picking another song" (#4305). */
	picking?: boolean;
}

/** A TV room notice (T-02, T-04): `TvNotice` (03 D-21) with `by` resolved; the TV renders `key` from en-tv. */
export interface TvNoticeView {
	id: TvNotice['id'];
	key: string;
	by?: PersonView;
	what?: string;
	/** `{b}`: the first name of the person it was done to. */
	name?: string;
	at: string;
	expiresAt: string;
}
