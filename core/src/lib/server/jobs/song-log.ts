// D-16 (A-24): one song's processing log for the admin: the song, how often it was sung, every attempt newest first,
// and, when its newest attempt failed, what A-24's failure sentence names: that run's first failure. See docs/SERVER.md#processing-metrics.
import type { AttemptRow, JobAttempt, Song, SongFailure, SongLog } from '../../contract';
import { attemptRow, type MetricsContext } from './admin-metrics';

/** Who asked for a job, when a singer did. */
export type AskedBy = (jobId: string) => { singerId: string; name: string } | null;

export interface SongLogDeps {
	/** The library's song, as a phone reads it. */
	song: (id: string) => Song | null;
	attempts: (mediaId: string) => JobAttempt[];
	sung: (mediaId: string) => number;
	askedBy: AskedBy;
	ctx: Pick<MetricsContext, 'nameOf' | 'titleOf' | 'hidden'>;
}

/** A song's finished attempts as rows, newest first. An attempt still open has no outcome yet: the admin queue says
 *  it's being made, not the log. */
function logRows(attempts: JobAttempt[], ctx: Pick<MetricsContext, 'nameOf' | 'titleOf'>): AttemptRow[] {
	return attempts
		.filter((a) => a.outcome !== null)
		.sort((a, b) => b.enqueuedAt - a.enqueuedAt || b.attempt - a.attempt)
		.map((a) => attemptRow(a, ctx));
}

/** When the newest of `rows` (newest first) failed: its id, and what the sentence names, the first failure in that
 *  run (the out-of-memory, not the hung retries after it), as party.js `failures` and A-06 do. */
function failureOf(rows: AttemptRow[], askedBy: AskedBy): { newestId: string; failure: SongFailure } | null {
	const newest = rows[0];
	if (newest?.outcome !== 'failed') return null;
	const first = rows.findLast((a) => a.processingId === newest.processingId && a.outcome === 'failed')!;
	const by = askedBy(first.jobId);
	return {
		newestId: newest.id,
		failure: {
			job: first.jobType,
			worker: first.workerName,
			reason: first.reason ?? first.error ?? '',
			...(by ? { by: { singerId: by.singerId, name: by.name } } : {})
		}
	};
}

/** A song's failure as the failures list reads it (A-23 §5): on the song's newest attempt only. */
export function lastFailure(
	attempts: JobAttempt[],
	askedBy: AskedBy,
	ctx: Pick<MetricsContext, 'nameOf' | 'titleOf'>
): { newestId: string; failure: SongFailure } | null {
	return failureOf(logRows(attempts, ctx), askedBy);
}

/** The log, or null for a song that isn't in the library, or a waiting surprise (the metrics never name one). Only
 *  finished attempts. */
export function songLog(d: SongLogDeps, mediaId: string): SongLog | null {
	const media = d.song(mediaId);
	if (!media || d.ctx.hidden.has(mediaId)) return null;
	const attempts = logRows(d.attempts(mediaId), d.ctx);
	const failed = failureOf(attempts, d.askedBy);
	return { media, sung: d.sung(mediaId), attempts, ...(failed ? { failure: failed.failure } : {}) };
}
