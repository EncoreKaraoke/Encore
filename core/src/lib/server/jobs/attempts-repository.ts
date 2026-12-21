// The ONLY place a duration is kept. Every attempt gets its own row: opened on queue entry, sealed on
// outcome, and a retry opens a NEW row rather than overwriting. The named lifecycle helpers below are the
// only supported way to touch a row — calling `transition` directly leaves no trace here.
// See docs/SERVER.md#the-attempt-ledger.

import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, notInArray, or, sql } from 'drizzle-orm';
import type { DB } from '../db/index';
import { jobAttempts } from '../db/schema';
import { ulid, type AsrEngine, type AttemptOutcome, type Job, type JobAttempt } from '../../contract';

/** An absent field means "not applicable to this step" and is recorded as NULL, never a placeholder: a
 *  fabricated value corrupts the per-model rollup that reads these columns. */
export interface AttemptFacts {
	engine?: string | null;
	model?: string | null;
	backend?: string | null;
	device?: string | null;
	threads?: number | null;
	asrModel?: string | null;
	syncMode?: string | null;
	aligner?: string | null;
	audioSec?: number | null;
	stages?: string | null; // per-stage breakdown, serialized, from job:complete
	selection?: string | null; // variant-pick provenance, serialized, from job:complete on align
	trail?: string | null; // the worker's decision history, serialized, from job:state / job:complete
	lyricsNote?: string | null; // why align published no lyrics, one of LYRICS_NOTES, from job:complete
	concurrency?: number | null; // the rest of the worker's profile, from hello, at assignment
	demucsJobs?: number | null;
	vadThreads?: number | null;
	emissionThreads?: number | null;
	asrCompute?: string | null;
	warmSeparator?: boolean | null;
	handSet?: string | null;
	profile?: string | null; // the setup's label (#5999), from hello, at assignment
	asrThreads?: number | null;
	asrBatch?: number | null;
	asrEngine?: AsrEngine | null;
	cohereBatch?: number | null;
	warmup?: boolean | null;
}

const DAY_MS = 86_400_000;
/** How long a sealed attempt is kept. See docs/SERVER.md#the-attempt-ledger. */
export const ATTEMPT_RETENTION_MS = 180 * DAY_MS;
/** How often the prune runs; the first reaper tick after boot runs it too. */
export const ATTEMPT_PRUNE_EVERY_MS = DAY_MS;

export class AttemptLedger {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	/** On enqueue AND requeue: both begin a fresh wait, so dating a retry from the job's `createdAt` would
	 *  charge it for the prior attempt's time. `attempt` comes from the ROW COUNT, not `job.attempts`,
	 *  which is deliberately not incremented on an ack-timeout and would undercount. */
	open(job: Pick<Job, 'id' | 'mediaId' | 'processingId' | 'jobType'>, now: number): JobAttempt {
		const attempt = this.#countFor(job.id) + 1;
		const row: JobAttempt = {
			id: ulid(now),
			jobId: job.id,
			mediaId: job.mediaId,
			processingId: job.processingId,
			jobType: job.jobType,
			attempt,
			workerId: null,
			enqueuedAt: now,
			assignedAt: null,
			startedAt: null,
			finishedAt: null,
			outcome: null,
			error: null,
			engine: null,
			model: null,
			backend: null,
			device: null,
			threads: null,
			asrModel: null,
			syncMode: null,
			aligner: null,
			audioSec: null,
			stages: null,
			selection: null,
			trail: null,
			lyricsNote: null,
			concurrency: null,
			demucsJobs: null,
			asrCompute: null,
			handSet: null,
			profile: null,
			vadThreads: null,
			emissionThreads: null,
			warmSeparator: null,
			asrThreads: null,
			asrBatch: null,
			asrEngine: null,
			cohereBatch: null,
			warmup: null
		};
		this.#db.insert(jobAttempts).values(row).run();
		return row;
	}

	/** Records what was ASKED for, plus the assigned worker's own profile (`WorkerProfile`). */
	assigned(jobId: string, workerId: string, facts: AttemptFacts, now: number): void {
		this.#patchOpen(jobId, { workerId, assignedAt: now, ...pickFacts(facts) });
	}

	/** `finishedAt − startedAt` is the number that matters. */
	started(jobId: string, now: number): void {
		this.#patchOpen(jobId, { startedAt: now });
	}

	/** After this the row is NEVER written again; a retry calls `open()`. `abandoned` covers a return to
	 *  the queue: the attempt is over even though the job lives on. */
	closed(jobId: string, outcome: AttemptOutcome, now: number, error?: string | null): void {
		this.#patchOpen(jobId, { finishedAt: now, outcome, error: error ?? null });
	}

	/** What the worker actually resolved, a different claim from `assigned`'s request. Only the REPORTED
	 *  fields are touched, so a partial report cannot blank out what dispatch already knew. */
	reportFacts(jobId: string, facts: AttemptFacts): void {
		const patch = pickFacts(facts);
		if (Object.keys(patch).length === 0) return;
		this.#patchOpen(jobId, patch);
	}

	/** Oldest first. */
	byMedia(mediaId: string): JobAttempt[] {
		return this.#db
			.select()
			.from(jobAttempts)
			.where(eq(jobAttempts.mediaId, mediaId))
			.orderBy(asc(jobAttempts.enqueuedAt))
			.all();
	}

	/** Oldest first; an end-to-end duration spans one of these. */
	byProcess(processingId: string): JobAttempt[] {
		return this.#db
			.select()
			.from(jobAttempts)
			.where(eq(jobAttempts.processingId, processingId))
			.orderBy(asc(jobAttempts.enqueuedAt))
			.all();
	}

	/** The attempt still in flight for a job, if any. At most one by construction. */
	openFor(jobId: string): JobAttempt | null {
		return this.#findOpen(jobId) ?? null;
	}

	/** A TIME window, not a row-count cap. Rows are windowed by their own `finishedAt`, so a pick whose earlier steps
	 *  finished before `sinceMs` arrives without them: `readySongs` leaves it out only when a surviving row was queued
	 *  before the window, and a pick clipped at a step boundary is not seen as straddling it (#4782). */
	finishedSince(sinceMs: number, limit = 20_000): JobAttempt[] {
		return this.#db
			.select()
			.from(jobAttempts)
			.where(and(isNotNull(jobAttempts.outcome), gte(jobAttempts.finishedAt, sinceMs)))
			.orderBy(desc(jobAttempts.finishedAt))
			.limit(limit)
			.all();
	}

	/** How many attempts ended `failed` since `sinceMs`: one COUNT (A-06's Failed today), no rows read. */
	failedSince(sinceMs: number): number {
		return (
			this.#db
				.select({ n: sql<number>`count(*)` })
				.from(jobAttempts)
				.where(and(eq(jobAttempts.outcome, 'failed'), gte(jobAttempts.finishedAt, sinceMs)))
				.get()?.n ?? 0
		);
	}

	/** Whether the log holds any sealed attempt at all: one row read, whatever the window (A-23's fresh box). */
	anySealed(): boolean {
		return this.#db
			.select({ id: jobAttempts.id })
			.from(jobAttempts)
			.where(isNotNull(jobAttempts.outcome))
			.limit(1)
			.get()
			? true
			: false;
	}

	/** Sealed attempts finished in `[fromMs, toMs)`, narrowed to one worker, one model (stems, speech or aligner) and
	 *  one job type (D-16), newest first. `notMedia` leaves songs out before the limit, so a hidden song's several
	 *  attempts never shorten the page (#5035). */
	finishedIn(
		f: {
			fromMs: number;
			toMs: number;
			workerId?: string;
			model?: string;
			jobType?: JobAttempt['jobType'];
			notMedia?: ReadonlySet<string>;
		},
		limit = 20_000
	): JobAttempt[] {
		const m = f.model;
		const not = f.notMedia?.size ? [...f.notMedia] : null;
		return this.#db
			.select()
			.from(jobAttempts)
			.where(
				and(
					isNotNull(jobAttempts.outcome),
					gte(jobAttempts.finishedAt, f.fromMs),
					lt(jobAttempts.finishedAt, f.toMs),
					f.workerId ? eq(jobAttempts.workerId, f.workerId) : undefined,
					f.jobType ? eq(jobAttempts.jobType, f.jobType) : undefined,
					m ? or(eq(jobAttempts.model, m), eq(jobAttempts.asrModel, m), eq(jobAttempts.aligner, m)) : undefined,
					not ? notInArray(jobAttempts.mediaId, not) : undefined
				)
			)
			.orderBy(desc(jobAttempts.finishedAt))
			.limit(limit)
			.all();
	}

	/** Every sealed attempt of these processes finished before `toMs`, whatever the window or filter: a pick's whole
	 *  run, so its outcome is not read from the rows a window clipped (#4782). */
	ofProcesses(ids: readonly string[], toMs: number): JobAttempt[] {
		const out: JobAttempt[] = [];
		// 500 ids a statement keeps well under SQLite's bound-parameter cap.
		for (let i = 0; i < ids.length; i += 500)
			out.push(
				...this.#db
					.select()
					.from(jobAttempts)
					.where(
						and(
							inArray(jobAttempts.processingId, ids.slice(i, i + 500)),
							isNotNull(jobAttempts.outcome),
							lt(jobAttempts.finishedAt, toMs)
						)
					)
					.all()
			);
		return out;
	}

	/** The latest SUCCESSFUL runs of one step, newest first, for the ETA (`eta.ts`): a fast failure is not
	 *  a measure of how long the work takes. */
	recentReady(jobType: JobAttempt['jobType'], limit: number): JobAttempt[] {
		return this.#db
			.select()
			.from(jobAttempts)
			.where(and(eq(jobAttempts.jobType, jobType), eq(jobAttempts.outcome, 'ready'), isNotNull(jobAttempts.startedAt)))
			.orderBy(desc(jobAttempts.finishedAt))
			.limit(limit)
			.all();
	}

	/** Deletes sealed attempts finished before `beforeMs`; an open attempt is never touched. */
	pruneFinishedBefore(beforeMs: number): void {
		this.#db
			.delete(jobAttempts)
			.where(and(isNotNull(jobAttempts.outcome), lt(jobAttempts.finishedAt, beforeMs)))
			.run();
	}

	#findOpen(jobId: string): JobAttempt | undefined {
		return this.#db
			.select()
			.from(jobAttempts)
			.where(and(eq(jobAttempts.jobId, jobId), isNull(jobAttempts.outcome)))
			.all()[0];
	}

	#countFor(jobId: string): number {
		const row = this.#db
			.select({ n: sql<number>`count(*)` })
			.from(jobAttempts)
			.where(eq(jobAttempts.jobId, jobId))
			.all();
		return Number(row[0]?.n ?? 0);
	}

	/** No-op when there is no open attempt, never a throw: the ledger is OBSERVABILITY and must never be
	 *  able to break a process. */
	#patchOpen(jobId: string, patch: Partial<JobAttempt>): void {
		const open = this.#findOpen(jobId);
		if (!open) return;
		this.#db.update(jobAttempts).set(patch).where(eq(jobAttempts.id, open.id)).run();
	}
}

function pickFacts(facts: AttemptFacts): Partial<JobAttempt> {
	const out: Partial<JobAttempt> = {};
	for (const k of [
		'engine',
		'model',
		'backend',
		'device',
		'threads',
		'asrModel',
		'syncMode',
		'aligner',
		'audioSec',
		'stages',
		'trail',
		'selection',
		'lyricsNote',
		'concurrency',
		'demucsJobs',
		'vadThreads',
		'emissionThreads',
		'asrCompute',
		'warmSeparator',
		'handSet',
		'profile',
		'asrThreads',
		'asrBatch',
		'asrEngine',
		'cohereBatch',
		'warmup'
	] as const) {
		if (facts[k] !== undefined) out[k] = facts[k] as never;
	}
	return out;
}
