// ENC-TVF-009 (SHARED §6, TVS-16/17, T-06 §1): the TV's room-action notices and its one band, as pure rules. The
// server holds the notices (D-21), so a reload inside a notice's 5 s shows it again; the TV only hides each at its own
// `expiresAt`. Skip and pause are bands, never notices (R23). Screens read these; none of them keeps its own queue.
import type { TvNotice, TvSnapshot } from '$lib/contract';
import type { PersonView, TvNoticeView } from '$lib/party/types';
import type { TvScreenId } from '../screen-of';

/** The notice keys that are T-06 bands (`notice.skip`) or its sticky Paused (`notice.pause`), and `fail.tv` (D-11). */
const BAND_KEYS = new Set(['notice.skip', 'notice.pause', 'fail.tv']);

/** TVS-17: where a screen shows a notice: T-04's top band, the screen's own bottom row, or nowhere. */
export function noticeSlot(screen: TvScreenId): 'top' | 'row' | null {
	if (screen === 'T-04') return 'top';
	return NO_NOTICE.has(screen) ? null : 'row';
}
const NO_NOTICE = new Set<TvScreenId>(['T-07', 'T-08', 'T-13', 'T-14', 'T-15', 'T-16']);

/** The person a notice names, from the snapshot's people (the server adds every live notice's actor). */
export function personOf(singerId: string | undefined, people: TvSnapshot['people']): PersonView | undefined {
	const p = singerId ? people[singerId] : undefined;
	if (!p || !singerId) return undefined;
	return {
		id: singerId,
		name: p.firstName,
		firstName: p.firstName,
		slot: p.slot,
		here: true,
		away: false,
		isHost: false,
		joinedAt: '',
		sungTonight: 0
	};
}

/** The snapshot's notices as the screens draw them, newest first, each with its actor. */
export function noticeViews(notices: readonly TvNotice[], people: TvSnapshot['people']): TvNoticeView[] {
	return notices.map((n) => ({
		id: n.id,
		key: n.key,
		by: personOf(n.by?.singerId, people),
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

export type BandKind = 'paused' | 'failed' | 'skipped' | 'lastCall' | 'back';
export interface Band {
	kind: BandKind;
	by?: PersonView;
}

/** T-06's inputs that aren't notices: the sticky pause (`now.pausedBy`), and the two local bands with their window. */
export interface BandInput {
	screen: TvScreenId;
	now: number;
	notices: readonly TvNoticeView[];
	pausedBy?: PersonView | null;
	lastCall?: { at: number; until: number };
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
	if (!h.pending) return h;
	const { id, by } = h.pending;
	return { window: { at: now, until: now + bandMs, ...(by && { by }) }, done: [...h.done, id].slice(-8) };
}

/** The precedence for bands that start together (T-06 §1): Paused > Couldn't play > Skipped > Last call > Connected. */
const RANK: Record<Exclude<BandKind, 'paused'>, number> = { failed: 0, skipped: 1, lastCall: 2, back: 3 };
const NO_BAND = new Set<TvScreenId>(['T-07', 'T-08', 'T-13', 'T-14', 'T-15', 'T-16']);

/** T-06: the one band at `now`, or null. Paused holds until the pause ends and nothing replaces it; otherwise the
 *  newest live timed band wins (a newer one replaces an older), and the precedence breaks a tie. */
export function bandAt(i: BandInput): Band | null {
	if (NO_BAND.has(i.screen)) return null;
	if (i.pausedBy) return { kind: 'paused', by: i.pausedBy };
	const timed: { kind: Exclude<BandKind, 'paused'>; at: number; by?: PersonView }[] = [];
	for (const n of i.notices) {
		if (Date.parse(n.expiresAt) <= i.now) continue;
		// R4C-12: never "couldn't play" on top of T-05's own failure; it shows once that has gone.
		const failed = n.key === 'fail.tv' && i.screen !== 'T-05';
		const kind = n.key === 'notice.skip' ? 'skipped' : failed ? 'failed' : null;
		if (kind) timed.push({ kind, at: Date.parse(n.at), by: n.by });
	}
	if (i.lastCall && i.lastCall.until > i.now) timed.push({ kind: 'lastCall', at: i.lastCall.at });
	if (i.back && i.back.until > i.now) timed.push({ kind: 'back', at: i.back.at });
	if (i.failed && i.failed.until > i.now && i.screen !== 'T-05')
		timed.push({ kind: 'failed', at: i.failed.at, ...(i.failed.by && { by: i.failed.by }) });
	if (!timed.length) return null;
	timed.sort((a, b) => b.at - a.at || RANK[a.kind] - RANK[b.kind]);
	const top = timed[0]!;
	return top.by ? { kind: top.kind, by: top.by } : { kind: top.kind };
}
