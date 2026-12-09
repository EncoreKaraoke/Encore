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
	queueEntries,
	roomCheckState,
	rooms,
	searchLog
} from '../db/schema';

export const SINGER_REFS: readonly Column[] = [
	performances.singerId,
	performances.partnerSingerId,
	performanceCheers.personKey,
	queueEntries.singerId,
	queueEntries.partnerSingerId,
	jobs.singerId,
	nights.endedBySingerId,
	nightOptOuts.subjectId,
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

/** Handled by name: `pruneIdleGuests` checks a playlist only when `owner_kind = 'singer'`, and
 *  `lyrics_reports.closed_by` holds an `admin:` label, never a singer id. */
export const SINGER_REFS_BY_NAME = ['playlists.owner_id', 'lyrics_reports.closed_by'] as const;
