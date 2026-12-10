// The periodic tick that enforces leases, plus the one-shot boot recovery. I/O orchestrator over the
// pure `sweep`/`inflightToRecover` policy (leases.ts) and the `JobRepository`. See docs/ARCHITECTURE.md §7.

import type { Job } from '../../contract';
import type { JobRepository } from './repository';
import { sweep, inflightToRecover } from './leases';
import { errorLine } from '../../error-report';

/** Called after the reaper requeues/fails jobs so the dispatcher can react. */
export type OnReaped = () => void;

/** Fires once per job the reaper moves to terminal `failed`. The reaper has no catalog access, so it
 *  hands the job up for the app to settle that song's readiness gate — skip this and a reaper-killed
 *  process leaves its gate mid-flight forever, holding up rotation. */
export type OnJobFailed = (job: Job) => void;

export interface ReaperOptions {
	/** Reaper cadence; §3 says ~3s. */
	tickMs?: number;
	/** Injected clock for deterministic tests (defaults to Date.now). */
	now?: () => number;
	/** Hook fired once per tick that changed ≥1 job (dispatch trigger). */
	onReaped?: OnReaped;
	/** Hook fired once per job moved to terminal `failed` this tick, so the app can settle its gate. */
	onFailed?: OnJobFailed;
	/** Fires once per job a lost lease requeued, with the attempts now spent, so the hub can back it off (#4786).
	 *  Not for boot recovery: a core restart is not the job's fault. */
	onRequeued?: (jobId: string, attempts: number) => void;
	/** Fires on EVERY tick, changed or not — `onReaped` means "capacity may have changed", `onTick` means
	 *  "time has passed". A purely time-based expiry (e.g. an unservable-job TTL checked only inside the
	 *  event-driven `WorkerHub.dispatch()`) never gets a `sweep()` action to trigger `onReaped`, so folding
	 *  this into `onReaped` would park such a job `queued` forever.
	 *  See tests/unit/server/jobs/terminal-failure-durability.test.ts. */
	onTick?: () => void;
}

export class JobReaper {
	#jobs: JobRepository;
	#tickMs: number;
	#now: () => number;
	#onReaped: OnReaped;
	#onFailed: OnJobFailed;
	#onRequeued: (jobId: string, attempts: number) => void;
	#onTick: () => void;
	#timer: ReturnType<typeof setInterval> | null = null;

	constructor(jobs: JobRepository, opts: ReaperOptions = {}) {
		this.#jobs = jobs;
		this.#tickMs = opts.tickMs ?? 3_000;
		this.#now = opts.now ?? Date.now;
		this.#onReaped = opts.onReaped ?? (() => {});
		this.#onFailed = opts.onFailed ?? (() => {});
		this.#onRequeued = opts.onRequeued ?? (() => {});
		this.#onTick = opts.onTick ?? (() => {});
	}

	/** One reaper pass. Returns the number of jobs changed. */
	tick(): number {
		const inflight = this.#jobs.listByStatus('assigned', 'running');
		const now = this.#now();
		const actions = sweep(inflight, now);
		for (const action of actions) {
			// The repository's revoke hook tells the worker that held it (#3845).
			if (action.kind === 'requeue') {
				this.#jobs.requeue(action.id, action.attempts, now);
				this.#onRequeued(action.id, action.attempts);
			} else this.#onFailed(this.#jobs.fail(action.id, action.error, now, action.attempts));
		}
		if (actions.length > 0) this.#onReaped();
		// onTick fires after onReaped so a tick that changed something has already redispatched first.
		this.#onTick();
		return actions.length;
	}

	/** Resets every in-flight job to queued at startup, before the tick loop runs; attempts are
	 *  preserved since a core restart isn't the worker's fault. Returns the number recovered. */
	recoverOnBoot(): number {
		const inflight = this.#jobs.listByStatus('assigned', 'running');
		const now = this.#now();
		// Walk the jobs the policy selected, not their ids, so each carries its own `attempts`.
		const recovering = new Set(inflightToRecover(inflight));
		for (const job of inflight) {
			// No worker is connected yet, so the hook's push reaches none: a worker that survived the restart learns
			// it from the `revoked` answer to the claim it sends on reconnect.
			if (recovering.has(job.id)) this.#jobs.requeue(job.id, job.attempts, now, 'RECOVER');
		}
		if (recovering.size > 0) this.#onReaped();
		return recovering.size;
	}

	/** Start the periodic reaper. Idempotent. */
	start(): void {
		if (this.#timer) return;
		// tick() writes SQLite (requeue/fail): a throw out of this interval (SQLITE_FULL, SQLITE_BUSY) is an
		// uncaught exception that kills the party. Log it; the next tick retries.
		this.#timer = setInterval(() => {
			try {
				this.tick();
			} catch (err) {
				console.error(`[reaper] tick failed, retrying next tick: ${errorLine(err)}`);
			}
		}, this.#tickMs);
		(this.#timer as { unref?: () => void }).unref?.();
	}

	/** Stop the periodic reaper (graceful shutdown / tests). */
	stop(): void {
		if (this.#timer) {
			clearInterval(this.#timer);
			this.#timer = null;
		}
	}
}
