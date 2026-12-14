// T-05 (D-47 `TvMaking`): which turn the TV shows being made, and its step rows from the song's jobs. Pure, so the
// rules are unit-tested; ws/room-tv.ts reads the jobs and the box's wait, and tv-snapshot.ts adds the song and singer.
// Relative imports only: server.ts reaches this through ws/room.ts.
import type { JobStatus } from '../../contract/core/types';
import type { JobType, SongState, TvMaking } from '../../contract/state';
import { readyMinutes } from '../jobs/eta';

/** T-05 §5: a failed step stays on the TV this long after its job failed, then the TV goes to the lobby. */
export const FAILED_HOLD_MS = 3_000;

/** What the jobs say about a song being made: its steps, its wait, and when its last step failed. */
export type MakingFacts = Pick<TvMaking, 'steps' | 'readyMin' | 'overdue'> & { failedAt?: number };

/** T-05's turn. The song on stage when it isn't ready; else, with nothing on stage, the first turn in line while its
 *  song is being made, or for `FAILED_HOLD_MS` after its making failed. A held song (no worker, D-12) is T-02's. The
 *  rotation is unchanged: it starts the next ready turn, so T-05 shows only while nothing else can sing. */
export function makingTurnOf<T extends { songId: string }>(
	o: { stage: T | null; front: T | undefined; stateOf: (songId: string) => SongState | undefined },
	facts: (songId: string) => MakingFacts,
	now: number
): { turn: T; facts: MakingFacts } | null {
	const t = o.stage ?? o.front;
	const state = t && o.stateOf(t.songId);
	if (!t || state === undefined || state === 'ready' || state === 'held') return null;
	const f = facts(t.songId);
	if (o.stage) return { turn: t, facts: f };
	if (f.failedAt !== undefined) return now - f.failedAt < FAILED_HOLD_MS ? { turn: t, facts: f } : null;
	return state === 'prep' ? { turn: t, facts: f } : null;
}

const CHAIN: readonly JobType[] = ['fetch', 'stems', 'align'];
const NAME: Record<JobType, string> = {
	fetch: 'Found the song',
	stems: 'Taking out the vocals',
	align: 'Timing the lyrics'
};

type Step = TvMaking['steps'][number];

/** `live`: each step's live job status (none for a step never enqueued); `failed`: the step whose job failed last.
 *  A step the song doesn't need (a local file never fetches) isn't listed; after a failed step, nothing is (R4C-12).
 *  A step is failed when its job failed, whichever job failed last (#5006). */
export function makingSteps(live: Partial<Record<JobType, JobStatus>>, failed: JobType | null): Step[] {
	const steps: Step[] = [];
	for (const job of CHAIN) {
		const status = live[job];
		if (status === 'failed' || (job === failed && !status)) {
			steps.push({ job, name: NAME[job], state: 'failed' });
			break;
		}
		// Fetch runs only for a song from the internet; stems and lyrics every song needs.
		if (!status && job === 'fetch') continue;
		const state: Step['state'] =
			status === 'ready' ? 'done' : status === 'assigned' || status === 'running' ? 'working' : 'next';
		steps.push({ job, name: NAME[job], state });
	}
	return steps;
}

type JobFact = { jobType: string; status: JobStatus; updatedAt: number; etaSec: number | null };

/** T-05's facts from the song's three live step jobs (fetch, stems, align; null where none runs), the readiness job
 *  that changed last, and the box's own wait for the song (`workerHub.readyIn`, #5160), the figure the singer's phone
 *  reads. With none, or once overdue, no number. A failed step counts until it is queued again; `holdEndsAt` is when
 *  its hold ends, so the TVs leave T-05 then (T-05 §1, #5005). */
export function makingFactsOf(
	jobs: readonly (JobFact | null | undefined)[],
	last: Omit<JobFact, 'etaSec'> | null | undefined,
	ready: { sec: number | null; overdue: boolean } | undefined
): { facts: MakingFacts; holdEndsAt: number | null } {
	const live: Partial<Record<JobType, JobStatus>> = {};
	for (const found of jobs) if (found) live[found.jobType as JobType] = found.status;
	const failed = last?.status === 'failed' && !live[last.jobType as JobType] ? (last.jobType as JobType) : null;
	const overdue = makingOverdue(jobs) || ready?.overdue === true;
	const sec = overdue || failed ? null : (ready?.sec ?? null);
	return {
		facts: {
			steps: makingSteps(live, failed),
			...(sec !== null && { readyMin: readyMinutes(sec) }),
			...(overdue && { overdue: true as const }),
			...(failed && { failedAt: last!.updatedAt })
		},
		holdEndsAt: failed ? last!.updatedAt + FAILED_HOLD_MS : null
	};
}

/** A live step past its estimate (`etaSec` < 0, `ETA_OVERDUE`): the figure the phone's "Taking longer than usual"
 *  reads, so T-05 can say the same. */
export function makingOverdue(live: readonly ({ etaSec: number | null } | null | undefined)[]): boolean {
	return live.some((j) => j?.etaSec != null && j.etaSec < 0);
}
