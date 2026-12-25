// ENC-TVF-009 (SHARED §6, TVS-16/17, T-06 §1): the TV's room-action notices and its one band, as pure rules. The
// server holds the notices (D-21), so a reload inside a notice's 5 s shows it again; the TV only hides each at its own
// `expiresAt`. Skip and pause are bands, never notices (R23). Screens read these; none of them keeps its own queue.
import type { Now, TvNotice, TvSnapshot } from '$lib/contract';
import { ROOM_CONTROLS, type RoomControl } from '$lib/contract/roles';
import { t } from '$lib/copy/en-tv';
import type { PersonView, TvNoticeView } from '$lib/party/types';
import { personOf } from '../person';
import type { TvScreenId } from '../screen-of';

/** The locked controls, in ROOM_CONTROLS order: all 10, `sound` included (DL-BLD-318). */
export const chipLocks = (locks: readonly string[]): RoomControl[] => ROOM_CONTROLS.filter((c) => locks.includes(c));
/** All 10 are locked: the chip says "Everything locked". */
export const everythingLocked = (locks: readonly string[]): boolean => chipLocks(locks).length === ROOM_CONTROLS.length;

/** TVS-19's words for the locks: 1 or 2 by label, 3 to 9 as "{n} of 10 locked", all 10 "Everything locked". */
export function lockWords(locks: readonly string[]): string {
	const on = chipLocks(locks);
	if (on.length === ROOM_CONTROLS.length) return t.tv.host.lockAll;
	if (on.length > 2) return t.tv.host.lockCount(on.length, ROOM_CONTROLS.length);
	return t.tv.host.locks(on.map((c) => t.tv.host.control[c]));
}

const HOST_NOTICES = new Set(['notice.host', 'notice.hostNow']);
/** DL-BLD-89 (#4447): the notices a screen with the host chip shows. The host's own notice of what the chip already says
 *  (that they are host, a lock it lists) would say it twice beside it, so it is left out. T-01, T-02 and T-03, the
 *  screens whose host chip stays beside a notice (#5271 nit 4). */
export function besideHostChip(
	notices: readonly TvNoticeView[],
	host: PersonView | null,
	locks: readonly string[]
): TvNoticeView[] {
	const chipSays = (n: TvNoticeView) => {
		if (!host || n.by?.id !== host.id) return false;
		if (HOST_NOTICES.has(n.key)) return true;
		if (n.key !== 'notice.lock') return false;
		// "Locked everything" repeats the chip only when every control is locked: only then does HostChip say so. A single
		// lock repeats it while the chip names its locks (1 or 2) or says everything; 3 to 9 is a count (DL-BLD-318).
		if (!n.what || n.what === 'all') return everythingLocked(locks);
		const on = chipLocks(locks);
		return (on.length <= 2 || everythingLocked(locks)) && on.includes(n.what as RoomControl);
	};
	return notices.filter((n) => !chipSays(n));
}

/** The notice keys that are T-06 bands (`notice.skip`) or its sticky Paused (`notice.pause`), and `fail.tv` (D-11). */
const BAND_KEYS = new Set(['notice.skip', 'notice.pause', 'fail.tv']);

/** A run of the `phase-crossfade` extra on core's clock: `to` is null while it fades; `held`, the room notices that
 *  arrived during it, as the server sent them (it drops each at its own `expiresAt`, so the TV keeps its copy). */
export interface Fade {
	from: number;
	to: number | null;
	held: readonly TvNotice[];
}

/** The fade with any room notice that arrived during it added to `held`; the same fade when none is new. */
export function catchInFade(fade: Fade, notices: readonly TvNotice[]): Fade {
	if (fade.to !== null) return fade;
	const ids = new Set(fade.held.map((n) => n.id));
	const add = notices.filter((n) => !BAND_KEYS.has(n.key) && Date.parse(n.at) >= fade.from && !ids.has(n.id));
	return add.length ? { ...fade, held: [...fade.held, ...add] } : fade;
}

/** T-09 §8 (TVS-28b, #5266): a room notice that arrives while the crossfade runs is held until it ends, then lives its
 *  whole time from then. A snapshot with nothing held comes back as it was. */
export function heldThroughFade(tv: TvSnapshot, fade: Fade | null): TvSnapshot {
	if (!fade?.held.length) return tv;
	const ids = new Set(fade.held.map((n) => n.id));
	const rest = tv.notices.filter((n) => !ids.has(n.id));
	const { to } = fade;
	if (to === null) return { ...tv, notices: rest };
	const shifted = fade.held.map((n) => {
		const life = Date.parse(n.expiresAt) - Date.parse(n.at);
		return { ...n, at: new Date(to).toISOString(), expiresAt: new Date(to + life).toISOString() };
	});
	// Newest first, as the server sends them.
	const notices = [...rest, ...shifted].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
	return { ...tv, notices };
}

/** TVS-17: where a screen shows a notice: T-04's top band, the screen's own bottom row, or nowhere. */
export function noticeSlot(screen: TvScreenId): 'top' | 'row' | null {
	if (screen === 'T-04') return 'top';
	return NO_NOTICE.has(screen) ? null : 'row';
}
const NO_NOTICE = new Set<TvScreenId>(['T-07', 'T-08', 'T-13', 'T-14', 'T-15', 'T-16']);

/** The snapshot's notices as the screens draw them, newest first, each with its actor (the server adds every live
 *  notice's actor to `people`). */
export function noticeViews(
	notices: readonly TvNotice[],
	people: TvSnapshot['people'],
	hostId?: string
): TvNoticeView[] {
	return notices.map((n) => ({
		id: n.id,
		key: n.key,
		by: personOf(people, n.by?.singerId, hostId) ?? undefined,
		...(n.what !== undefined ? { what: n.what } : {}),
		...(n.name !== undefined ? { name: n.name } : {}),
		at: n.at,
		expiresAt: n.expiresAt
	}));
}

/** TVS-17: what a notice slot shows at `now` (ms): the newest live notice that isn't a band, and how many others are
 *  live behind it ("+{n} more" in row mode; top mode shows the newest only). Two never overlap: one shows at a time. */
export function noticeAt(notices: readonly TvNoticeView[], now: number): { notice: TvNoticeView; more: number } | null {
	const live = notices.filter((n) => !BAND_KEYS.has(n.key) && Date.parse(n.expiresAt) > now);
	return live.length ? { notice: live[0]!, more: live.length - 1 } : null;
}

export type BandKind = 'paused' | 'failed' | 'skipped' | 'back';
export interface Band {
	kind: BandKind;
	/** When a timed band's event happened (none on the sticky pause): two bands with one sentence are two events. */
	at?: number;
	by?: PersonView;
}

/** Whether T-06 reads the song on stage as paused: `now.state` is `paused` and it isn't held for a failure's notice
 *  (`now.heldUntil`, D-11). A hold reads `paused` too, but T-06 shows its Couldn't play, not Paused (#5231). */
export const pausedOnStage = (now: Pick<Now, 'state' | 'heldUntil'> | null | undefined): boolean =>
	now?.state === 'paused' && !now.heldUntil;

/** T-06's inputs that aren't notices: the sticky pause (`now.pausedBy`), and the local Connected again band with its window. */
export interface BandInput {
	screen: TvScreenId;
	now: number;
	notices: readonly TvNoticeView[];
	/** The song is paused (`pausedOnStage`), whether or not anyone is named for it (#4949). */
	paused?: boolean;
	pausedBy?: PersonView | null;
	back?: { at: number; until: number };
	/** A couldn't-play band held back while T-05 was up, with its own window from when T-05 went (`holdFailed`). */
	failed?: { at: number; until: number; by?: PersonView };
}

/** #2795: a `fail.tv` that lands while T-05 is up (R4C-12 keeps it off) waits for it, keyed by the notice. */
export interface FailHold {
	/** The notice held while T-05 is up, and who it names. */
	pending?: { id: string; by?: PersonView };
	/** Its band, from when T-05 went, for the band's whole length. */
	window?: { at: number; until: number; by?: PersonView };
	/** The notices already given their window, so a T-05 that comes back holds none of them twice. */
	done: readonly string[];
}

/** The hold after this moment: on T-05 a live `fail.tv` is held; the first moment off T-05, a held one gets its own
 *  `bandMs` from `now`. Pure; TvApp keeps the result and passes its `window` to `bandAt`. */
export function holdFailed(
	h: FailHold,
	screen: TvScreenId,
	notices: readonly TvNoticeView[],
	now: number,
	bandMs: number
): FailHold {
	if (screen === 'T-05') {
		if (h.pending) return h;
		const n = notices.find((x) => x.key === 'fail.tv' && Date.parse(x.expiresAt) > now && !h.done.includes(x.id));
		return n ? { ...h, pending: { id: n.id, ...(n.by && { by: n.by }) } } : h;
	}
	if (!h.pending) {
		// A live one off T-05 shows its band now (`bandAt`): a T-05 that comes back never holds it again (#5358).
		const shown = notices
			.filter((x) => x.key === 'fail.tv' && Date.parse(x.expiresAt) > now && !h.done.includes(x.id))
			.map((x) => x.id);
		return shown.length ? { ...h, done: [...h.done, ...shown].slice(-8) } : h;
	}
	const { id, by } = h.pending;
	return { window: { at: now, until: now + bandMs, ...(by && { by }) }, done: [...h.done, id].slice(-8) };
}

/** The precedence for bands that start together (T-06 §1): Paused > Couldn't play > Skipped > Connected. T-03's
 *  last-song plate says last call itself (#4830), so it has no band. */
const RANK: Record<Exclude<BandKind, 'paused'>, number> = { failed: 0, skipped: 1, back: 2 };
const NO_BAND = new Set<TvScreenId>(['T-07', 'T-08', 'T-13', 'T-14', 'T-15', 'T-16']);

/** The screens that wear the one header (ENC-NGTV-004: Singing; #6052: Between), whose left slot says the band's
 *  Couldn't play, Paused or Skipped (`liveStates`). */
export const HEADER_SCREENS: ReadonlySet<TvScreenId> = new Set<TvScreenId>(['T-02', 'T-04']);

/** The band T-06 draws over `screen`: on a screen with the header only Back online, which the header has no word
 *  for; on every other screen the band whole, so a headerless screen never loses one (#6057). */
export const bandShown = (band: Band | null, screen: TvScreenId | null): Band | null =>
	band && screen && HEADER_SCREENS.has(screen) && band.kind !== 'back' ? null : band;

/** T-06: the one band at `now`, or null. Paused holds until the pause ends and nothing replaces it; otherwise the
 *  newest live timed band wins (a newer one replaces an older), and the precedence breaks a tie. */
export function bandAt(i: BandInput): Band | null {
	if (NO_BAND.has(i.screen)) return null;
	if (i.pausedBy) return { kind: 'paused', by: i.pausedBy };
	// A pause no person sent, or by someone who has left: "Paused", whole.
	if (i.paused) return { kind: 'paused' };
	const timed: { kind: Exclude<BandKind, 'paused'>; at: number; by?: PersonView }[] = [];
	for (const n of i.notices) {
		if (Date.parse(n.expiresAt) <= i.now) continue;
		// R4C-12: never "couldn't play" on top of T-05's own failure; it shows once that has gone.
		const failed = n.key === 'fail.tv' && i.screen !== 'T-05';
		const kind = n.key === 'notice.skip' ? 'skipped' : failed ? 'failed' : null;
		if (kind) timed.push({ kind, at: Date.parse(n.at), by: n.by });
	}
	if (i.back && i.back.until > i.now) timed.push({ kind: 'back', at: i.back.at });
	if (i.failed && i.failed.until > i.now && i.screen !== 'T-05')
		timed.push({ kind: 'failed', at: i.failed.at, ...(i.failed.by && { by: i.failed.by }) });
	if (!timed.length) return null;
	timed.sort((a, b) => b.at - a.at || RANK[a.kind] - RANK[b.kind]);
	const top = timed[0]!;
	return top.by ? { kind: top.kind, at: top.at, by: top.by } : { kind: top.kind, at: top.at };
}
