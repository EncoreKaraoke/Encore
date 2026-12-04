// The Screens page's row shape and its drift chip. See docs/FRONTEND.md#the-screens-page.
import type { TvShow } from '$lib/contract';

/** One row of GET /api/room/screens (server/rooms/tv-screens.ts `ScreenView`). */
export interface ScreenRow {
	/** The screen's `tvId` (its cookie's hash), or `s<socket key>` for a cookieless one, which lives as long as it. */
	id: string;
	name: string;
	isTv: boolean;
	/** Copy minus TV, in ms (positive: ahead). Null for the TV, and for a copy with no fresh report. */
	driftMs: number | null;
	/** Opened in the last minute and not yet named: the page's Spotlight. */
	isNew: boolean;
	/** A cookieless screen can never hold the seat (docs/SERVER.md#the-tv-seat). */
	canBeTv: boolean;
	/** Every screen but the room's TV. One standing in for it while it is off can go (docs/SERVER.md#screens). */
	canRemove: boolean;
	/** What it shows. The TV always shows everything, whatever is stored. */
	show: TvShow;
}

/** A quiet copy's distance from the TV, "12 ms behind" or "in step"; null for the TV or a copy with no fresh report. */
export function driftChip(s: Pick<ScreenRow, 'isTv' | 'driftMs'>): string | null {
	if (s.isTv || s.driftMs === null) return null;
	const ms = Math.round(Math.abs(s.driftMs));
	if (ms === 0) return 'in step';
	return `${ms} ms ${s.driftMs < 0 ? 'behind' : 'ahead'}`;
}
