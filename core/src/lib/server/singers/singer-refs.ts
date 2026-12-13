// Every column that can name a singer, so the guest prune (#3953) keeps any guest still named. A schema column naming
// a singer that is in neither list fails tests/unit/server/singers/singer-refs.test.ts.
import type { Column } from 'drizzle-orm';
import {
	crates,
	hostAsks,
	hostInvites,
	jobs,
	lyricsReports,
	needsYouSeen,
	nightDiscards,
	nightOptOuts,
	nights,
	performanceCheers,
	performances,
	playbackState,
	playlists,
	queueEntries,
	roomCheckState,
	rooms,
	searchLog
} from '../db/schema';

export const SINGER_REFS: readonly Column[] = [
	performances.singerId,
	performances.partnerSingerId,
	performanceCheers.singerId,
	queueEntries.singerId,
	queueEntries.partnerSingerId,
	jobs.singerId,
	nights.endedBySingerId,
	nightOptOuts.singerId,
	playlists.singerId,
	nightDiscards.singerId,
	lyricsReports.bySingerId,
	searchLog.singerId,
	crates.createdBy,
	needsYouSeen.seenBy,
	rooms.hostSingerId,
	rooms.featuredBy,
	rooms.endedBySingerId,
	rooms.endAfterBySingerId,
	roomCheckState.hiddenBy,
	roomCheckState.askedBy,
	hostInvites.fromSingerId,
	hostInvites.toSingerId,
	hostInvites.askedBy,
	hostAsks.singerId,
	// "Paused by" the song on stage names (#4147).
	playbackState.pausedBy
];

/** Handled by name: `lyrics_reports.closed_by` holds an `admin:` label, never a singer id. */
export const SINGER_REFS_BY_NAME = ['lyrics_reports.closed_by'] as const;
