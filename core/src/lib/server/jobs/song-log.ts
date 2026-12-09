// D-16 (A-24): one song's processing log for the admin: the song, how often it was sung, every attempt newest first,
// and, when its newest attempt failed, what A-24's fail line names, from that attempt. See docs/SERVER.md#processing-metrics.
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

/** When the newest of `rows` (newest first) failed: its id, and what the lean line names, from that same attempt
 *  (the last hung try, not the out-of-memory before it), as A-06's Needs you item does (#3872). Who was waiting is
 *  whoever asked for any job of that run: a retry is its own job, which nobody asked for. */
function failureOf(rows: AttemptRow[], askedBy: AskedBy): { newestId: string; failure: SongFailure } | null {
	const newest = rows[0];
	if (newest?.outcome !== 'failed') return null;
	const run = rows.filter((a) => a.processingId === newest.processingId);
	const by = run.map((a) => askedBy(a.jobId)).find(Boolean);
	return {
		newestId: newest.id,
		failure: {
			job: newest.jobType,
			worker: newest.workerName,
			reason: newest.reason ?? newest.error ?? '',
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
