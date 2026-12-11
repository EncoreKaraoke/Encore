// Wires the queue's `remove` op to the job system, so a removed row's process actually stops instead of
// finishing unseen and holding a concurrency slot.
//
// Deliberately NOT wired into `leave`: an in-flight process SURVIVES a leave, because a processed
// instrumental is a durable library asset anyone can reuse, while an explicit remove is "stop this one".

import { isTerminalJob, type JobType, type QueueEntry, type ServerEvent, type Media } from '../../contract';
import type { JobRepository } from './repository';
import { settleLyricsGate, settleStemsGate } from './process';

// An exhaustive `Record<JobType, { onRemove }>` rather than a `JobType[]` literal, so TypeScript forces every new
// JobType to be listed and a forgotten one is a typecheck failure rather than a silently un-cancellable
// process. The loop walks `PIPELINE_JOB_TYPES`, derived from these keys, so it cannot drift from them.
// The value: does a turn's remove cancel it? A Make it again is the host's library work, not the turn's, so only
// a song delete stops it (#4030).
const CANCELLABLE_JOB_TYPES: Record<JobType, { onRemove: boolean }> = {
	fetch: { onRemove: true },
	stems: { onRemove: true },
	align: { onRemove: true },
	'stems-upgrade': { onRemove: true },
	'stems-remake': { onRemove: false },
	'align-remake': { onRemove: false },
	// A key made for the turns waiting on the song (#4514): with none left, nobody will sing it.
	shift: { onRemove: true }
};
const PIPELINE_JOB_TYPES = Object.keys(CANCELLABLE_JOB_TYPES) as readonly JobType[];

export interface CancelJobsDeps {
	jobs: JobRepository;
	/** AFTER the remove. Two singers sharing a song share ONE job, so a process may only be cancelled
	 *  when nothing left in the queue still needs that media. */
	remainingEntries: QueueEntry[];
	now: () => number;
	/** Lets a cancel un-strand the song the way a terminal FAILURE does: cancelling the JOB alone leaves
	 *  `stemStatus` at the 'queued' requestProcess set, stranding it as "processing" forever. */
	mediaById?: Map<string, Media>;
	broadcast?: (event: ServerEvent) => void;
	/** The song itself is going (delete), so the host's remakes go too; a turn's remove leaves them. */
	songGone?: boolean;
}

export interface CancelResult {
	/** Job ids moved to `canceled`. Empty when the media was still needed, or had no live process. */
	canceled: string[];
	/** Worker ids that held a cancelled job, each sent `job:cancel` by the repository's revoke hook (#3845). */
	notifiedWorkers: string[];
}

/** Unless another queue entry still references it. Idempotent for media that was never processing. */
export function cancelJobsForMedia(mediaId: string, deps: CancelJobsDeps): CancelResult {
	const result: CancelResult = { canceled: [], notifiedWorkers: [] };

	// A surviving entry pointing at this media means the process is SHARED and must live on.
	if (deps.remainingEntries.some((e) => e.mediaId === mediaId)) return result;

	const canceledTypes = new Set<JobType>(); // which gate(s) to settle below

	for (const jobType of PIPELINE_JOB_TYPES) {
		if (!deps.songGone && !CANCELLABLE_JOB_TYPES[jobType].onRemove) continue;
		const job = deps.jobs.findLive(mediaId, jobType);
		// `findLive` includes `ready`, and `cancel` throws on that illegal transition, so skip it.
		if (!job || isTerminalJob(job.status)) continue;

		// cancel() tells the holding worker itself, before it clears workerId. The worker frees its own slot on the
		// next heartbeat, and a proactive release here could double-free while racing an in-flight completion.
		if (job.workerId) result.notifiedWorkers.push(job.workerId);
		deps.jobs.cancel(job.id, deps.now());
		result.canceled.push(job.id);
		canceledTypes.add(jobType);
	}

	// ONLY when something was actually cancelled: a no-op must not walk an unrelated media's status.
	// Settles whichever gate the cancelled types belong to, mirroring worker-hub's terminal-failure path.
	// Without it the media reads 'processing' forever and refuses a re-process, since nothing else resets
	// the gate `requestProcess` opened.
	if (result.canceled.length > 0 && deps.mediaById) {
		const stemsSettled =
			(canceledTypes.has('fetch') || canceledTypes.has('stems')) && settleStemsGate(mediaId, deps.mediaById);
		const lyricsSettled = canceledTypes.has('align') && settleLyricsGate(mediaId, deps.mediaById);
		if (stemsSettled || lyricsSettled) {
			// 'canceled', not 'failed' and not left 'queued': 'queued' re-strands the row as processing, and
			// 'failed' tells the guest who removed the song that karaoke-making failed.
			deps.broadcast?.({ type: 'media:status', mediaId, status: 'canceled', pct: 0 });
		}
	}

	return result;
}
