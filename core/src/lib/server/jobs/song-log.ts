// D-16 (A-24): one song's processing log for the admin: the song, how often it was sung, every attempt newest first,
// and, when its newest attempt failed, what A-24's failure sentence names. See docs/SERVER.md#processing-metrics.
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

/** The log, or null for a song that isn't in the library, or a waiting surprise (the metrics never name one). */
export function songLog(d: SongLogDeps, mediaId: string): SongLog | null {
	const media = d.song(mediaId);
	if (!media || d.ctx.hidden.has(mediaId)) return null;
	const attempts = [...d.attempts(mediaId)]
		.sort((a, b) => b.enqueuedAt - a.enqueuedAt || b.attempt - a.attempt)
		.map((a) => attemptRow(a, d.ctx));
	const newest = attempts[0];
	const by = newest?.outcome === 'failed' ? d.askedBy(newest.jobId) : null;
	return {
		media,
		sung: d.sung(mediaId),
		attempts,
		...(newest?.outcome === 'failed'
			? {
					failure: {
						job: newest.jobType,
						worker: newest.workerName,
						reason: newest.reason ?? newest.error ?? '',
						...(by ? { by: { singerId: by.singerId, name: by.name } } : {})
					}
				}
			: {})
	};
}
