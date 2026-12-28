// C-08 Screens (§3-§5): what each screen's card says, from D-41's `Screen` row, the room's TV status (D-21) and the
// `tv` check (D-13). The TV card's problem strip is Reload when it dropped, Pair when it never connected; another
// screen's is Fix when it runs behind. See docs/FRONTEND.md#c-08-screens.
import type { Check, Screen, TvStatus } from '$lib/contract';
import type { ScreenShows } from '$lib/contract/screens';
import { t } from '$lib/copy';

const k = t.room.screens;

export interface CardTag {
	/** C15 Tag variants (§4). */
	variant: 'ok' | 'warn' | 'no' | 'info';
	/** DS-06: an icon and the word. */
	icon?: 'wifi' | 'alert' | 'check';
	label: string;
}
export type CardFix = { kind: 'reload' | 'pair' | 'fix'; line: string; label: string };
export interface Card {
	tag: CardTag;
	fix: CardFix | null;
}

/** ENC-NGSET-005: Show's choices in the open row, the spec's two first (settings.md §5), then the board. */
export const SHOWS: readonly ScreenShows[] = ['all', 'words', 'board'];

/** "Lyrics and line" / "Lyrics" / "Up next board", for the row's value and the saved toast; `short`, the board is
 *  Show's segment, "Up next". */
export function showsLabel(s: ScreenShows, short = false): string {
	if (s === 'board') return short ? t.room.screen.board : k.showsBoard;
	return s === 'words' ? t.room.screen.words : t.room.screen.all;
}

/** A screen's name, or "Screen {n}" by its place among tonight's screens until it has one. */
export const nameOf = (s: Screen, all: readonly Screen[]): string =>
	s.name ?? k.unnamed(all.findIndex((x) => x.id === s.id) + 1);

export interface CardContext {
	tv: TvStatus;
	tvCheck: Check['state'] | undefined;
	/** The box's address as the phone reached it, for "Open {addr}/tv". */
	addr: string;
	/** A Fix this phone sent and the server has not answered yet. */
	fixing: boolean;
}

const RECONNECTING: CardTag = { variant: 'warn', icon: 'wifi', label: k.reconnecting };
const NOT_CONNECTED: CardTag = { variant: 'no', icon: 'alert', label: k.notConnected };

export function cardOf(s: Screen, c: CardContext): Card {
	if (s.main && (s.status === 'reconnecting' || c.tv === 'reconnecting'))
		return { tag: RECONNECTING, fix: { kind: 'reload', line: k.tvDown, label: k.reload } };
	if (s.main && (s.status === 'not-connected' || c.tvCheck === 'not-ready'))
		return { tag: NOT_CONNECTED, fix: { kind: 'pair', line: k.pairLine(c.addr), label: t.room.check.tv.fix } };
	if (s.status === 'reconnecting') return { tag: RECONNECTING, fix: null };
	if (s.status === 'not-connected') return { tag: NOT_CONNECTED, fix: null };
	if (c.fixing || s.sync === 'syncing') return { tag: { variant: 'info', label: k.syncing }, fix: null };
	if (s.sync === 'behind')
		return {
			tag: { variant: 'warn', icon: 'alert', label: k.outOfSync },
			fix: { kind: 'fix', line: k.behind(s.behindSec ?? 0), label: k.fix }
		};
	return { tag: { variant: 'ok', icon: 'check', label: k.inSync }, fix: null };
}
