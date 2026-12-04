// T-05 (D-47 `TvMaking`): the step rows for the song on stage that is still being made, from its jobs. Pure, so the
// rules are unit-tested; ws/room.ts reads the jobs and the typical time, and tv-snapshot.ts adds the song and singer.
// Relative imports only: server.ts reaches this through ws/room.ts.
import type { JobStatus } from '../../contract/core/types';
import type { JobType, TvMaking } from '../../contract/state';

const CHAIN: readonly JobType[] = ['fetch', 'stems', 'align'];
const NAME: Record<JobType, string> = {
	fetch: 'Found the song',
	stems: 'Taking out the vocals',
	align: 'Timing the lyrics'
};

type Step = TvMaking['steps'][number];

/** `live`: each step's live job status (none for a step never enqueued); `failed`: the step whose job failed last.
 *  A step the song doesn't need (a local file never fetches) isn't listed; after a failed step, nothing is (R4C-12). */
export function makingSteps(live: Partial<Record<JobType, JobStatus>>, failed: JobType | null): Step[] {
	const steps: Step[] = [];
	for (const job of CHAIN) {
		const status = live[job];
		if (job === failed && (!status || status === 'failed')) {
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
