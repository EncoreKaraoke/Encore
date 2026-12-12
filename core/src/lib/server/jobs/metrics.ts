// PURE functions over JobAttempt rows — no DB, no dates, no I/O, so every number the dashboard shows
// is pinned by a unit test.

import { capText, type JobAttempt, type JobType } from '../../contract';

/** Bucket by a derived key, FIRST-SEEN key order preserved — every rollup below either walks its own key
 *  order or sorts, so the order only settles ties. A null/undefined key is NOT grouped: several rollups
 *  have rows carrying no axis to group on (a row written before process ids existed has no process). */
function groupBy<T, K>(items: Iterable<T>, keyOf: (item: T) => K | null | undefined): Map<K, T[]> {
	const out = new Map<K, T[]>();
	for (const item of items) {
		const key = keyOf(item);
		if (key === null || key === undefined) continue;
		const list = out.get(key);
		if (list) list.push(item);
		else out.set(key, [item]);
	}
	return out;
}

/** Processing time in ms — start of work to finish, excluding every kind of waiting. */
export function processingMs(a: JobAttempt): number | null {
	if (a.startedAt === null || a.finishedAt === null) return null;
	return Math.max(0, a.finishedAt - a.startedAt);
}

/** Time spent waiting in the queue before a worker took it. */
export function queueWaitMs(a: JobAttempt): number | null {
	if (a.assignedAt === null) return null;
	return Math.max(0, a.assignedAt - a.enqueuedAt);
}

/** Nearest-rank percentile, not interpolated: samples are tiny (a self-hosted box may have eight
 *  processes total) and an interpolated p95 over eight points would invent a value nothing measured. */
export function percentile(values: number[], p: number): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const rank = Math.ceil((p / 100) * sorted.length);
	// Clamped into [0, length-1] over a list the guard above proved non-empty, so this read cannot miss.
	return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))]!;
}

export function mean(values: number[]): number | null {
	if (values.length === 0) return null;
	return values.reduce((s, v) => s + v, 0) / values.length;
}

/** The last attempt of each job, so a retry stands in for the attempt it replaced. */
export function lastAttempts(list: JobAttempt[]): JobAttempt[] {
	return [...groupBy(list, (a) => a.jobId).values()].map((tries) =>
		tries.reduce((x, y) => (y.attempt > x.attempt ? y : x))
	);
}

/** A pick reached ready: it separated, and its final align ended ready. The ledger is read as sealed rows only,
 *  so a song still in flight fails on its missing align, and a lyrics-only re-align on its missing stems. */
export function pickReachedReady(list: JobAttempt[]): boolean {
	const last = lastAttempts(list);
	const ready = (t: JobType) => last.some((a) => a.jobType === t && a.outcome === 'ready');
	return ready('stems') && ready('align');
}

/** One song that reached ready, as goal 2 measures it: pick to ready as a multiple of the song's length. */
export interface ReadySong {
	processingId: string;
	mediaId: string;
	/** The worker that ran the stems step, the one that sets the pace. */
	workerId: string | null;
	device: string | null;
	threads: number | null;
	audioSec: number;
	totalMs: number;
	/** totalMs ÷ song length. */
	multiple: number;
	/** Where totalMs went. `waitMs` is the rest: queueing, gaps between steps and abandoned retries. */
	waitMs: number;
	fetchMs: number;
	stemsMs: number;
	alignMs: number;
}

/** Picks that reached ready (`pickReachedReady`), plus how many of those could not be measured. */
export interface ReadySongs {
	songs: ReadySong[];
	/** Reached ready with no known song length, so no multiple. */
	noLength: number;
	/** Reached ready with a finish at or before its start: the clock jumped back. */
	badClock: number;
}

/** A retried song counts, its retry time included; a failed one never does. See docs/SERVER.md#when-a-song-counts-as-made. */
export function readySongs(attempts: JobAttempt[], windowStartMs: number | null = null): ReadySongs {
	const out: ReadySongs = { songs: [], noLength: 0, badClock: 0 };
	for (const [processingId, all] of groupBy(attempts, (a) => a.processingId || null)) {
		const list = all.filter((a) => a.finishedAt !== null);
		if (list.length === 0 || !pickReachedReady(list)) continue;
		const start = Math.min(...list.map((a) => a.enqueuedAt));
		if (windowStartMs !== null && start < windowStartMs) continue;
		const audioSec = Math.max(0, ...list.map((a) => a.audioSec ?? 0));
		if (audioSec <= 0) {
			out.noLength++;
			continue;
		}
		const totalMs = Math.max(...list.map((a) => a.finishedAt!)) - start;
		if (totalMs <= 0) {
			out.badClock++;
			continue;
		}
		const last = lastAttempts(list);
		const stepMs = (t: JobType) => last.filter((a) => a.jobType === t).reduce((s, a) => s + (processingMs(a) ?? 0), 0);
		const [fetchMs, stemsMs, alignMs] = [stepMs('fetch'), stepMs('stems'), stepMs('align')];
		// pickReachedReady guarantees a stems attempt, the step that sets the pace.
		const pace = last.find((a) => a.jobType === 'stems')!;
		out.songs.push({
			processingId,
			mediaId: list[0]!.mediaId,
			workerId: pace.workerId,
			device: pace.device,
			threads: pace.threads,
			audioSec,
			totalMs,
			multiple: totalMs / 1000 / audioSec,
			waitMs: Math.max(0, totalMs - fetchMs - stemsMs - alignMs),
			fetchMs,
			stemsMs,
			alignMs
		});
	}
	return out;
}

export interface SpeedStats {
	n: number;
	p50Multiple: number | null;
	p90Multiple: number | null;
	/** The typical song's length, so the multiple can be said in minutes too. */
	p50AudioSec: number | null;
}

export function speed(songs: ReadySong[]): SpeedStats {
	const multiples = songs.map((s) => s.multiple);
	return {
		n: songs.length,
		p50Multiple: percentile(multiples, 50),
		p90Multiple: percentile(multiples, 90),
		p50AudioSec: percentile(
			songs.map((s) => s.audioSec),
			50
		)
	};
}

export const ERROR_CLASSES = [
	'rate-limited',
	'removed',
	'hung',
	'worker-lost',
	'silent',
	'out-of-memory',
	'other'
] as const;
export type ErrorClass = (typeof ERROR_CLASSES)[number];

// First match wins, so the specific causes sit above the broad ones.
const ERROR_PATTERNS: [ErrorClass, RegExp][] = [
	['silent', /digital silence/i],
	['out-of-memory', /out of memory|cannot allocate memory|failed to allocate/i],
	// The worker hub's own line, and the prototype's log line the fixtures port (admin-data.js).
	['hung', /stopped as hung|stopped: no progress/i],
	['worker-lost', /worker died|lease expired/i],
	['rate-limited', /\b429\b|too many requests|rate.?limit/i],
	['removed', /video unavailable|private video|been removed|no longer available|copyright|terms of service/i]
];

export function classifyError(error: string | null): ErrorClass {
	if (!error) return 'other';
	return ERROR_PATTERNS.find(([, re]) => re.test(error))?.[0] ?? 'other';
}

export interface FailureStats {
	cause: ErrorClass;
	/** Distinct songs, since one song can fail on several attempts. */
	songs: number;
	attempts: number;
	lastSeenAt: number;
	/** The newest message, cut short, so an `other` can still be read. */
	lastError: string | null;
}

/** Failed attempts grouped by cause, most songs first. Abandoned attempts were retried, so they are not here. */
export function failures(attempts: JobAttempt[]): FailureStats[] {
	const groups = groupBy(
		attempts.filter((a) => a.outcome === 'failed'),
		(a) => classifyError(a.error)
	);
	return [...groups.entries()]
		.map(([cause, list]) => {
			const newest = list.reduce((x, y) => ((y.finishedAt ?? 0) > (x.finishedAt ?? 0) ? y : x));
			return {
				cause,
				songs: new Set(list.map((a) => a.mediaId)).size,
				attempts: list.length,
				lastSeenAt: newest.finishedAt ?? 0,
				lastError: newest.error ? capText(newest.error, 200) : null
			};
		})
		.sort((a, b) => b.songs - a.songs || b.lastSeenAt - a.lastSeenAt);
}

const CSV_COLUMNS = [
	'id',
	'jobId',
	'mediaId',
	'processingId',
	'jobType',
	'attempt',
	'workerId',
	'enqueuedAt',
	'assignedAt',
	'startedAt',
	'finishedAt',
	'outcome',
	'error',
	'engine',
	'model',
	'backend',
	'device',
	'threads',
	'vadThreads',
	'emissionThreads',
	'concurrency',
	'demucsJobs',
	'asrCompute',
	'warmSeparator',
	'asrThreads',
	'asrBatch',
	'warmup',
	'handSet',
	'asrModel',
	'syncMode',
	'audioSec'
] as const satisfies readonly (keyof JobAttempt)[];

function csvCell(v: unknown): string {
	if (v === null || v === undefined) return '';
	let s = String(v);
	// A leading = + - @ makes a spreadsheet run the cell as a formula; error text comes from tools we don't control.
	if (/^[=+\-@\t\r]/.test(s) && typeof v === 'string') s = `'${s}`;
	return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** What a waiting surprise's row leaves blank: anything that could lead back to its song (#4568). */
const SECRET_COLUMNS: ReadonlySet<string> = new Set(['mediaId', 'processingId', 'error']);

/** The attempts as CSV, one row each, times in epoch ms. A `hidden` song's row stays, so the count is still the
 *  metrics' `n`, without its song. */
export function attemptsCsv(attempts: JobAttempt[], hidden: ReadonlySet<string> = new Set()): string {
	const cell = (a: JobAttempt, c: (typeof CSV_COLUMNS)[number]) =>
		hidden.has(a.mediaId) && SECRET_COLUMNS.has(c) ? '' : csvCell(a[c]);
	const rows = attempts.map((a) => CSV_COLUMNS.map((c) => cell(a, c)).join(','));
	return [CSV_COLUMNS.join(','), ...rows].join('\r\n') + '\r\n';
}

/** Whether a set of measurements is worth quoting as an average — a mean over two self-hosted samples
 *  otherwise reads with the same authority as one over two hundred. The UI labels below this as provisional. */
export const CONFIDENT_SAMPLE = 10;

export function isAnecdote(n: number): boolean {
	return n < CONFIDENT_SAMPLE;
}
