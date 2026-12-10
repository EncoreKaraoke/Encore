// A-10 Test this worker: the sheet's step rows from `GET …/test/{testId}`, pure so the unit tests read them.
import type { WorkerTest } from '$lib/contract/admin-http';
import type { JobType } from '$lib/contract/state';

const ORDER: readonly JobType[] = ['fetch', 'stems', 'align'];
/** What core records on every step it never got to when the worker drops off (worker-test.ts `dropped`). */
export const DROPPED = 'worker disconnected';

/** A-10 (#4993): the sheet closing on a finished or refused test spends it, so the next open is Ready to start; a test
 *  still running keeps its steps, and one that ends while closed shows its result on the next open. */
export const spentOnClose = (wasOpen: boolean, open: boolean, running: boolean) => wasOpen && !open && !running;

export interface TestRow {
	job: JobType;
	state: 'wait' | 'run' | 'ok' | 'no';
	ms?: number;
	error?: string;
}

/** One row per job the worker has on, in A-10's order, plus any step core ran that the page didn't know was on.
 *  Each step shows what core recorded for it: every step reads the sample itself, so a later one still runs after
 *  a failure. A step core never reached because the worker dropped off is still Waiting. */
export function testRows(does: Partial<Record<JobType, boolean>>, view: WorkerTest | null): TestRow[] {
	const steps = view?.result.steps ?? [];
	const firstDrop = steps.findIndex((s) => s.error === DROPPED);
	return ORDER.filter((job) => does[job] || steps.some((s) => s.job === job)).map((job) => {
		const i = steps.findIndex((s) => s.job === job);
		const step = steps[i];
		if (step && !(step.error === DROPPED && i > firstDrop))
			return { job, state: step.ok ? 'ok' : 'no', ms: step.ms, ...(step.error ? { error: step.error } : {}) };
		return { job, state: view?.running === job ? 'run' : 'wait' };
	});
}

/** The test is over once core runs no step; null while it runs or before it starts. The first failed step, if any. */
export function testOutcome(view: WorkerTest | null): { ok: boolean; failed?: JobType } | null {
	if (!view || view.running) return null;
	const failed = view.result.steps.find((s) => !s.ok)?.job;
	return failed ? { ok: false, failed } : { ok: true };
}
