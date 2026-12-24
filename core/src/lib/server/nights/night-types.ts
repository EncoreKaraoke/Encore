// Your night's shapes and limits, shared by its rows (night-rows-repository.ts) and its rules (repository.ts).

import type { PersonRef } from '../../contract/roles';

/** A room's night ends after this long with no turn; the next turn starts a new one. */
export const NIGHT_GAP_MS = 6 * 3_600_000;
/** A guest's turns go after this; a kept person's stay until Delete me. */
export const GUEST_NIGHTS_RETENTION_MS = 90 * 86_400_000;
export const NIGHT_SWEEP_EVERY_MS = 86_400_000;
/** DL-BLD-59: a skipped turn counts as sung after this much playback; under it, it was a wrong pick or false start. */
export const SUNG_MIN_PLAY_MS = 30_000;
/** How long an unkept turn is held for the recap: as far back as "Tonight" looks. */
export const UNKEPT_HOLD_MS = 48 * 3_600_000;

/** `cut`: still on stage when End the night closed it (#5357). It never counts as sung, as the finale's totals, read
 *  in the Undo window before it was written, never counted it; it is ended at End now, not at the close. */
export type TurnEnd = 'finished' | 'skipped' | 'failed' | 'cut';

export interface Turn {
	roomId: string;
	singerId: string;
	personId: string | null;
	mediaId: string;
	entryId: string;
	startedAt: number;
	endedAt: number;
	end: TurnEnd;
	keyShift: number;
	guideLevel: number | null;
	/** A joined duet's partner (D-07); absent for a solo. */
	partnerSingerId?: string | null;
	partnerPersonId?: string | null;
	/** D-35 `nights.place`: the room's name, written when the night's first turn makes the row. */
	place?: string | null;
}

export interface TurnCounts {
	keyChanges: number;
	/** Who cheered, one entry per person (keyed by person id once kept, else singer id), and when they first did (D-06). */
	cheerers: Map<string, { by: PersonRef; at: number }>;
	/** NEW-08: every cheer, each op's `n` counted (Between's burst); not kept on disk. Absent is none. */
	cheers?: number;
}

/** Whose history a read or delete covers: tonight's singer, and their kept person when the device proves it. */
export interface HistoryOwner {
	singerId: string;
	personId: string | null;
}

export interface NightSummary {
	id: string;
	startedAt: number;
	endedAt: number;
	songs: number;
}

/** D-35: a night whose rows of `owner` go when it ends instead of being kept: Delete history (tonight is kept for the
 *  room's live recap) or Keep turned off mid-night. */
export interface Discard {
	roomId: string;
	nightId: string;
	owner: HistoryOwner;
	why: 'history' | 'keep';
	/** Delete history: they had sung before tonight, so tonight's recap still does not count them a first (D-17). */
	sangBefore?: boolean;
	/** When the night was found ended. Kept for UNKEPT_HOLD_MS after, since the turn End the night stopped is written
	 *  just after the close (`recordTurn` defers it), and the next settle drops it too. */
	settledAt?: number;
}

/** A turn as the room's recap reads it (D-17): a kept row, or one held in memory for someone who opted out. */
export interface RecapTurn {
	roomId: string;
	entryId: string;
	singerId: string;
	personId: string | null;
	partnerSingerId: string | null;
	partnerPersonId: string | null;
	mediaId: string;
	startedAt: number;
	endedAt: number;
	end: TurnEnd;
	/** People who cheered. */
	cheers: number;
	/** The singer said "Don't keep my nights": never written, counted in the recap, never named. */
	unkept?: true;
}
