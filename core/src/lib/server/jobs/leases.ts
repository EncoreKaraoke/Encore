// Pure lease policy — no DB, no clock, no IO; the I/O orchestrator is reaper.ts. A job is "owned" by a
// worker only while a deadline the reaper checks hasn't passed; the lease kind is inferred from the
// job's STATUS, not stored separately. The ack lease (assigned, pre-accept) and the progress lease (running)
// each burn an attempt on expiry. See docs/ARCHITECTURE.md §7.

import type { Job } from '../../contract';

export interface LeaseConfig {
	/** Grace for a worker to `job:accept` after dispatch before requeue (§3, default 10s). */
	ackTimeoutMs: number;
	/** Grace for the next `job:progress` while running before assumed-dead (§3, default 30s). A heartbeat does not
	 *  refresh it; the worker is told half of it as its heartbeat interval. */
	progressLeaseMs: number;
}

export const DEFAULT_LEASE_CONFIG: LeaseConfig = {
	ackTimeoutMs: 10_000,
	progressLeaseMs: 30_000
};

/** The ONE place the retry-exhaustion rule is written; `sweep` below and worker-hub's `job:failed`
 *  handler both call it rather than re-testing `attempts >= maxAttempts` themselves, so a policy change
 *  (e.g. a per-job-type cap) cannot leave the two call sites silently disagreeing about when a job is dead. */
export function attemptsExhausted(attempts: number, maxAttempts: number): boolean {
	return attempts >= maxAttempts;
}

/** Deadline to stamp on a job at dispatch (`assign`) — the ack lease. */
export function ackDeadline(now: number, cfg: LeaseConfig = DEFAULT_LEASE_CONFIG): number {
	return now + cfg.ackTimeoutMs;
}

/** Deadline to stamp on `accept`/`progress` — the (re)freshed progress lease. */
export function progressDeadline(now: number, cfg: LeaseConfig = DEFAULT_LEASE_CONFIG): number {
	return now + cfg.progressLeaseMs;
}

/** What the reaper should do with one expired job. */
export type ReapAction =
	| { id: string; kind: 'requeue'; attempts: number; reason: 'ack-timeout' | 'progress-lease-expired' }
	| { id: string; kind: 'fail'; attempts: number; error: string };

/** A lost lease on an `assigned` or `running` job: either burns an attempt and fails at the cap. An offer never
 *  accepted counts too (#4573), or a job that crashes its worker before `job:accept` is offered forever. */
export function lostLease(job: Job): ReapAction {
	const attempts = job.attempts + 1;
	const reason = job.status === 'assigned' ? 'ack-timeout' : 'progress-lease-expired';
	if (!attemptsExhausted(attempts, job.maxAttempts)) return { id: job.id, kind: 'requeue', attempts, reason };
	const what = reason === 'ack-timeout' ? 'never accepted the job' : 'died: progress-lease expired';
	return {
		id: job.id,
		kind: 'fail',
		attempts,
		error: `worker ${what} (attempts exhausted ${attempts}/${job.maxAttempts})`
	};
}

/** PURE — reaper.ts applies the actions: each expired `assigned` or `running` job's `lostLease`. */
export function sweep(jobs: Job[], now: number): ReapAction[] {
	return jobs
		.filter((job) => job.status === 'assigned' || job.status === 'running')
		.filter((job) => job.leaseExpiresAt != null && now > job.leaseExpiresAt)
		.map(lostLease);
}

/** Boot recovery: every owning WS session is gone by definition, so every in-flight job resets to
 *  `queued`. PURE — returns ids for the caller to requeue. Attempts are NOT incremented; a core
 *  restart isn't the worker's fault. */
export function inflightToRecover(jobs: Job[]): string[] {
	return jobs.filter((j) => j.status === 'assigned' || j.status === 'running').map((j) => j.id);
}
