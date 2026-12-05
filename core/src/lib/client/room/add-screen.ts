// C-09 Add a screen (§5, §7, §11): what the sheet's QR plate shows, read off the party and the invite. Pure, so the
// rules are unit-tested; AddScreenSheet renders them and PartyAddScreen feeds them.
import type { Check, Screen } from '$lib/contract';
import type { ScreenInvite } from '$lib/contract/screens';

export type PlateState = 'loading' | 'default' | 'copied' | 'success' | 'error';

/** §4's order: a joined screen wins, then the copied flash, then no invite yet, then the box problem. */
export function plateState(o: {
	invite: ScreenInvite | null;
	joined: Screen | null;
	copied: boolean;
	joinBad: boolean;
}): PlateState {
	if (o.joined) return 'success';
	if (o.copied) return 'copied';
	if (!o.invite) return 'loading';
	return o.joinBad ? 'error' : 'default';
}

/** §11's comparison set: the screens there when the sheet opened, taken again when a whole snapshot replaces the room
 *  (`snapshots` moved on: a resync, another room), since a screen that joins comes as a room update (#3031). */
export interface Baseline {
	snapshots: number;
	ids: ReadonlySet<string>;
}
export const baselineOf = (prev: Baseline | null, snapshots: number, screens: readonly Screen[]): Baseline =>
	prev && prev.snapshots === snapshots ? prev : { snapshots, ids: new Set(screens.map((s) => s.id)) };

/** §7 Live and §11: any screen that wasn't there when the sheet opened, whoever's code it scanned. A screen taken out
 *  (or a fifth one turned away, T-15) never counts. */
export function newScreenOf(before: ReadonlySet<string>, screens: readonly Screen[]): Screen | null {
	return screens.find((s) => !before.has(s.id) && s.status !== 'removed') ?? null;
}

/** The address under the code: the invite's URL as a person would type it, without the scheme (#1791). */
export const shownAddress = (url: string): string => url.replace(/^https?:\/\//, '');

/** D-13: the box can't be reached from phones, so a second screen can't open the link either. */
export const joinBad = (checks: readonly Check[]): boolean =>
	checks.some((c) => c.id === 'join' && (c.state === 'not-ready' || c.state === 'needs-you'));

/** §11: when to fetch a new code, so the one shown never expires under the sheet. A past or bad time is now. */
export function refetchInMs(invite: ScreenInvite, nowMs: number): number {
	const at = Date.parse(invite.expiresAt);
	return Number.isFinite(at) ? Math.max(0, at - nowMs) : 0;
}
