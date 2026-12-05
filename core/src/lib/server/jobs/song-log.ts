// D-16 (A-24): one song's processing log for the admin: the song, how often it was sung, every attempt newest first,
// and, when its newest attempt failed, what A-24's failure sentence names: that run's first failure. See docs/SERVER.md#processing-metrics.
import type { JobAttempt, Song, SongLog } from '../../contract';
import { attemptRow, type MetricsContext } from './admin-metrics';

export interface SongLogDeps {
	/** The library's song, as a phone reads it. */
	song: (id: string) => Song | null;
	attempts: (mediaId: string) => JobAttempt[];
	sung: (mediaId: string) => number;
	/** Who asked for the job, when a singer did. */
	askedBy: (jobId: string) => { singerId: string; name: string } | null;
	ctx: Pick<MetricsContext, 'nameOf' | 'titleOf' | 'hidden'>;
}

/** The log, or null for a song that isn't in the library, or a waiting surprise (the metrics never name one). Only
 *  finished attempts. */
export function songLog(d: SongLogDeps, mediaId: string): SongLog | null {
	const media = d.song(mediaId);
	if (!media || d.ctx.hidden.has(mediaId)) return null;
	// An attempt still open has no outcome yet: the admin queue says it's being made, not this log.
	const attempts = d
		.attempts(mediaId)
		.filter((a) => a.outcome !== null)
		.sort((a, b) => b.enqueuedAt - a.enqueuedAt || b.attempt - a.attempt)
		.map((a) => attemptRow(a, d.ctx));
	const newest = attempts[0];
	// The sentence names what first went wrong in that run (the out-of-memory, not the hung retries after it), as
	// party.js `failures` and A-06 do.
	const first =
		newest?.outcome === 'failed'
			? attempts.findLast((a) => a.processingId === newest.processingId && a.outcome === 'failed')
			: undefined;
	const by = first ? d.askedBy(first.jobId) : null;
	return {
		media,
		sung: d.sung(mediaId),
		attempts,
		...(first
			? {
					failure: {
						job: first.jobType,
						worker: first.workerName,
						reason: first.reason ?? first.error ?? '',
						...(by ? { by: { singerId: by.singerId, name: by.name } } : {})
					}
				}
			: {})
	};
}
