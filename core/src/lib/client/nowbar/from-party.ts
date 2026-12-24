// G-18 §4, §7: what the Now bar reads off the party store, as pure functions so each rule is tested once. The bar
// itself reads no store field; `PartyNowBar` hands these to it.
import { t } from '$lib/copy';
import type { CheckId, HostState, RoomView, Screen, TvStatus } from '$lib/contract';
import type { MyStatus, NowView, PersonView, SongView } from '$lib/party/types';
import type { Now } from '$lib/contract';
import { needsFix } from '$lib/client/room/checks';
import { partShown, type DrawerPart } from '$lib/client/drawer/snaps';

/** The song on stage with its people and song resolved; null when nothing is on or a row hasn't arrived yet. */
export function nowViewOf(
	now: Now | null,
	view: { person(id: string): PersonView | null; song(id: string): SongView | null }
): NowView | null {
	if (!now) return null;
	const singer = view.person(now.singer.singerId);
	const song = view.song(now.songId);
	const partner = now.partner ? view.person(now.partner.singerId) : null;
	if (!singer || !song || (now.partner && !partner)) return null;
	const pausedBy = now.pausedBy ? (view.person(now.pausedBy.singerId) ?? undefined) : undefined;
	return {
		turnId: now.turnId,
		singer,
		partner,
		song,
		state: now.state,
		startedAt: now.startedAt,
		positionSec: now.positionSec,
		positionAt: now.positionAt,
		durationSec: now.durationSec,
		...(pausedBy ? { pausedBy } : {}),
		keyShift: now.keyShift,
		guideLevel: now.guideLevel,
		...(now.beat ? { beat: now.beat } : {}),
		lyricsUrl: now.lyricsUrl,
		canKey: now.canKey,
		...(now.forRoom && { forRoom: true as const })
	};
}

/** Setup checks still to fix ("Setup: 2 to fix"): `needsFix` (H-03's rule, #5083), and neither skipped for the room
 *  nor hidden on this phone (`hidden`, the device's list; C-01 §7). */
export const toFixOf = (
	room: Pick<RoomView, 'checks'> | null,
	hidden: (id: CheckId) => boolean = () => false
): number => room?.checks.filter((c) => needsFix(c) && !c.hiddenForRoom && !hidden(c.id)).length ?? 0;

export interface Dot {
	/** What is new, once per party: the seen list stores this. */
	key: string;
	/** The handle's "New: …" (`nowbar.dot.*`). */
	reason: string;
}

/**
 * The handle's dot (G-18 §5 "Something new"): a host invite not yet answered (C-25), else a host's locks while
 * someone else holds the host, else setup checks to fix when nobody else does. None while you sing (R4A-21).
 * shortcut: "moved up 2 places" and a duet invite join when the line's deltas say so (G-20, G-23).
 */
export function dotOf(p: {
	meId: string | null;
	host: HostState | null;
	hostName: string;
	toFix: number;
	started: boolean;
	singing: boolean;
	nowMs: number;
	invite?: { id: string; expiresAt: string } | null;
}): Dot | null {
	if (p.singing || !p.meId) return null;
	if (p.invite && p.nowMs < Date.parse(p.invite.expiresAt))
		return { key: `host-invite:${p.invite.id}`, reason: t.nowbar.dot.hostInvite(p.hostName) };
	const h = p.host;
	const other = !!h && h.by.singerId !== p.meId;
	const lapsed = !!h?.away && p.nowMs >= Date.parse(h.away.opensAt);
	if (other && !lapsed && (h.all || h.locks.length > 0)) {
		const n = h.locks.length;
		return {
			key: `lock:${h.by.singerId}:${h.all ? 'all' : [...h.locks].sort().join(',')}`,
			reason: t.nowbar.dot.lock(p.hostName, n, h.all)
		};
	}
	if (!other && !p.started && p.toFix > 0) return { key: `setup:${p.toFix}`, reason: t.nowbar.dot.setup(p.toFix) };
	return null;
}

/** G-18 §5's hint: the pages it may show on. */
const HINT_PAGES = ['/', '/search', '/crates'];
export const hintPage = (path: string): boolean => HINT_PAGES.includes(path) || path.startsWith('/browse/');

/** The songs after the first hint that bring it back once, while the drawer has never been opened (G-18 §5). */
export const HINT_AGAIN_AFTER = 3;

/**
 * G-18 §5: the first-time hint, and which one. After your first Add, on a browsing page, once per phone ("Pull up for
 * the line" while you're in it, else "Pull up for what's playing"); again once if the drawer is still unopened 3 songs
 * later. Never while you sing, nor with the drawer open. Nor while the pill's tone is set (offline, "You're next"), or
 * the TV is reconnecting, whose line 2 the hint would replace (R4A-06): it waits, unseen, until it can show. `key` is
 * what the phone remembers having shown.
 */
export function hintOf(p: {
	me: MyStatus;
	/** The pill's `tone` (pill.ts). */
	tone: 'offline' | 'next' | null;
	tv: 'ok' | 'reconnecting' | 'sound-off';
	hasPick: boolean;
	path: string;
	drawerOpen: boolean;
	seen: ReadonlySet<string>;
	songs: number;
	hintSongsAt: number | null;
}): { kind: 'line' | 'playing'; key: 'pill-hint' | 'pill-hint-again' } | null {
	if (p.drawerOpen || p.me.kind === 'singing' || p.tone || p.tv !== 'ok') return null;
	if (!p.hasPick || !hintPage(p.path)) return null;
	const kind = p.me.kind === 'in-line' || p.me.kind === 'next' ? 'line' : 'playing';
	if (!p.seen.has('pill-hint')) return { kind, key: 'pill-hint' };
	const again =
		!p.seen.has('pill-hint-again') &&
		!p.seen.has('drawer-opened') &&
		p.hintSongsAt !== null &&
		p.songs - p.hintSongsAt >= HINT_AGAIN_AFTER;
	return again ? { kind, key: 'pill-hint-again' } : null;
}

/** D-26: the beat ring's pulse; null without a tempo (the token's default then). Shared with the TV's beat dots. */
export { beatMsOf } from '$lib/beat';

/** R5-26: the bar is over your turn on /turn and while On deck itself shows, in the drawer or the wide panel; not
 *  while that entry shows the song card because On deck has no turn (#5771). */
export const overTurnOf = (o: {
	onTurn: boolean;
	drawer: DrawerPart | undefined;
	panelAt: DrawerPart | null;
	deckTurn: string | null;
}): boolean => {
	const deck = (at: DrawerPart | null | undefined) => !!at && partShown(at, o.deckTurn) === 'deck';
	return o.onTurn || deck(o.drawer) || deck(o.panelAt);
};

/** C-DRW-01: where opening lands. The host opens at the song card (Pause and Skip in two taps); in the line, the
 *  line; else the song. */
export const opensAt = (me: MyStatus, isHost: boolean): 'song' | 'line' =>
	isHost ? 'song' : me.kind === 'in-line' || me.kind === 'next' ? 'line' : 'song';

/** What the bar says of the room's TV (`tv.status`), and whether it still counts as lost. A TV gone past the seat's
 *  15 s grace (`TV_SEAT_GRACE_MS`) reads `none`, and it is still gone, so "TV reconnecting" stays until it is back
 *  (`ok`). A seat that was never held, or freed with no drop first, reads ok. A dropped TV the host then removes also
 *  stays "reconnecting" until a TV is back: rare, and the host just chose it. */
export function tvOf(status: TvStatus, lost: boolean): { tv: 'ok' | 'reconnecting'; lost: boolean } {
	const down = status === 'reconnecting' || (status === 'none' && lost);
	return { tv: down ? 'reconnecting' : 'ok', lost: down };
}

/** NG-037: your next turn's song, for "You're next · Purple Rain" and "Nice one · Jolene is 6th": the turn of yours
 *  at your place, else your first in the line. */
export function mySongOf(
	place: number | undefined,
	lineOrder: readonly string[],
	turns: ReadonlyMap<string, { mine: boolean; out?: boolean; place: number | null; songId: string }>,
	title: (songId: string) => string | undefined
): string {
	const mine = lineOrder.map((id) => turns.get(id)).filter((x) => !!x && x.mine && !x.out);
	const turn = mine.find((x) => x!.place === place) ?? mine[0];
	return (turn && title(turn.songId)) ?? '';
}

/** NG-037's "After your song; the next song plays": the turn on stage after your own, remembered across bars. `mine`
 *  is your last turn on stage; `after` the one that followed it, for as long as it plays.
 *  shortcut: kept on this phone only, so a reload during the next song forgets "Nice one"; a server field would keep it. */
export interface AfterMine {
	mine: string;
	after: string;
}
export function afterMineOf(prev: AfterMine, onStage: string | null, yours: boolean): AfterMine {
	if (!onStage) return prev;
	if (yours) return { mine: onStage, after: '' };
	if (prev.mine && !prev.after && onStage !== prev.mine) return { ...prev, after: onStage };
	return prev;
}

/** #4513 (choice A1): the room's TV can't play sound, told to the two people who will walk to it, the host and the
 *  next singer. Everyone else's bar is unchanged. */
export const soundOffFor = (
	screens: readonly Pick<Screen, 'main' | 'soundOff'>[],
	who: { isHost: boolean; next: boolean }
): boolean => (who.isHost || who.next) && screens.some((s) => s.main && s.soundOff);
