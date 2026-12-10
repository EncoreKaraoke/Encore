// D-16 (A-23): the admin's processing metrics and failure list, built on metrics.ts's rollups over the filtered
// attempts. PURE: rows, names and the local day in; no DB, no clock.
import {
	attemptHandSet,
	attemptStages,
	capText,
	PROFILE_SETTINGS,
	realtimeFactor,
	SEPARATOR_ENGINES,
	type AttemptRow,
	type AttemptSettings,
	type FailurePage,
	type JobAttempt,
	type JobKind,
	type Metrics,
	type ModelStat,
	type ProfileSetting,
	type SongFailure,
	type StageSplit,
	type WorkerStat
} from '../../contract';
import {
	classifyError,
	failures,
	isAnecdote,
	lastAttempts,
	mean,
	percentile,
	pickReachedReady,
	processingMs,
	queueWaitMs,
	readySongs
} from './metrics';
import { isGpuAccelerator } from './saved-workers';

export interface MetricsContext {
	nameOf: (workerId: string) => string;
	titleOf: (mediaId: string) => string;
	/** Songs not to name (a waiting surprise): left out of the per-song splits. */
	hidden: ReadonlySet<string>;
	/** The local calendar day of an instant, `YYYY-MM-DD`. */
	dayOf: (ms: number) => string;
}

export const localDay = (ms: number): string => {
	const d = new Date(ms);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const sec = (ms: number | null | undefined): number | null => (ms === null || ms === undefined ? null : ms / 1000);
const deviceOf = (d: string | null): 'gpu' | 'cpu' => (isGpuAccelerator(d ?? undefined) ? 'gpu' : 'cpu');
const isAlign = (t: JobKind) => t === 'align' || t === 'align-remake';
const isStems = (t: JobKind) => t === 'stems' || t === 'stems-upgrade' || t === 'stems-remake';
const modelLabel = (id: string) => SEPARATOR_ENGINES.flatMap((e) => e.models).find((m) => m.id === id)?.label ?? id;

interface SongPick {
	mediaId: string;
	reached: boolean;
	/** Not ready, and a job's last try ended in a failure: a run still going ended nothing yet. */
	failed: boolean;
	finishedAt: number;
	/** Pick to ready, or null when it did not reach ready or began before the window (its span would be short). */
	readyMs: number | null;
}

/** The whole runs of the processes with a row in `rows`: their attempts in `history` (every sealed attempt up to the
 *  window's end, `AttemptLedger.ofProcesses`). A song's outcome is its process's, never the rows a window or a filter
 *  kept: a stems step sealed before midnight, or one a `jobType=align` filter leaves out, still counts (#4782). */
function runsOf(rows: JobAttempt[], history: JobAttempt[]): JobAttempt[] {
	const ids = new Set(rows.flatMap((a) => (a.processingId ? [a.processingId] : [])));
	return history.filter((a) => ids.has(a.processingId));
}

/** One row per process in the rows, whether it reached ready (`pickReachedReady`). */
function picks(attempts: JobAttempt[], fromMs: number | null): SongPick[] {
	const by = new Map<string, JobAttempt[]>();
	for (const a of attempts)
		if (a.processingId && a.finishedAt !== null) by.set(a.processingId, [...(by.get(a.processingId) ?? []), a]);
	return [...by.values()].map((list) => {
		const start = Math.min(...list.map((a) => a.enqueuedAt));
		const finishedAt = Math.max(...list.map((a) => a.finishedAt!));
		const reached = pickReachedReady(list);
		const whole = fromMs === null || start >= fromMs;
		return {
			mediaId: list[0]!.mediaId,
			reached,
			failed: !reached && lastAttempts(list).some((a) => a.outcome === 'failed' || a.outcome === 'abandoned'),
			finishedAt,
			readyMs: reached && whole && finishedAt > start ? finishedAt - start : null
		};
	});
}

/** A-23's songs, not runs (#5201): a song is made once if any run made it, failed if none did and one failed. A run
 *  still going, or a lyrics-only re-make of a Ready song, ended nothing, so it is neither. */
function songsOf(all: SongPick[]): { made: number; ended: number } {
	const made = madeSet(all);
	const failed = new Set(all.filter((p) => p.failed && !made.has(p.mediaId)).map((p) => p.mediaId));
	return { made: made.size, ended: made.size + failed.size };
}

/** The distinct songs among the picks that reached ready: two runs that made one song count it once (#5201). */
const madeSet = (all: SongPick[]) => new Set(all.filter((p) => p.reached).map((p) => p.mediaId));
const songsMade = (all: SongPick[]): number => madeSet(all).size;

/** Songs whose process has a row in `rows` (so it last finished in their span) and reached ready over its whole run in
 *  `history`, each counted once as A-23's "In this range" counts them. */
export const madeIn = (rows: JobAttempt[], history: JobAttempt[]): number =>
	songsMade(picks(runsOf(rows, history), null));

function modelStats(list: JobAttempt[], keyOf: (a: JobAttempt) => string | null, ctx: MetricsContext): ModelStat[] {
	const groups = new Map<string, JobAttempt[]>();
	for (const a of list) {
		const k = keyOf(a);
		if (k !== null) groups.set(k, [...(groups.get(k) ?? []), a]);
	}
	return [...groups.values()]
		.map((rows) => {
			// Every row in a group shares the key, so the first names it.
			const a = rows[0]!;
			return {
				...(isAlign(a.jobType)
					? { model: a.asrModel!, label: a.asrModel!, aligner: a.aligner ?? null }
					: { model: a.model!, label: modelLabel(a.model!) }),
				runs: rows.length,
				avgSec: sec(mean(rows.map((r) => processingMs(r)!))),
				speed: mean(rows.map(realtimeFactor).filter((v): v is number => v !== null)),
				on: [...new Set(rows.flatMap((r) => (r.workerId ? [ctx.nameOf(r.workerId)] : [])))]
			};
		})
		.sort((a, b) => b.runs - a.runs);
}

/** Each step's parts (`attemptStages`) over the ready attempts, in the order they first appear. */
function inside(ready: JobAttempt[]): Metrics['timeSplit']['inside'] {
	const by = new Map<string, { jobType: JobKind; part: string; ms: number[] }>();
	for (const a of ready)
		for (const s of attemptStages(a)) {
			const k = `${a.jobType}|${s.stage}`;
			if (!by.has(k)) by.set(k, { jobType: a.jobType, part: s.stage, ms: [] });
			by.get(k)!.ms.push(s.ms);
		}
	return [...by.values()].map(({ ms, ...g }) => ({ ...g, runs: ms.length, avgSec: mean(ms)! / 1000 }));
}

/** The filtered rows' `Metrics`. `week`/`today` are the unfiltered rows since 7 days ago and since local midnight;
 *  `fresh`, that the log holds no sealed attempt at all.
 *  `history` holds every sealed attempt, to the window's end, of the processes in `attempts`: the per-song made,
 *  failed share, pick-to-ready times and split read those whole runs (`runsOf`). */
export function adminMetrics(
	attempts: JobAttempt[],
	history: JobAttempt[],
	range: { fromMs: number; toMs: number },
	made: { today: number; week: number; fresh: boolean },
	ctx: MetricsContext
): Metrics {
	const ready = attempts.filter((a) => a.outcome === 'ready' && a.startedAt !== null && a.finishedAt !== null);
	const runs = runsOf(attempts, history);
	const all = picks(runs, range.fromMs);
	const done = all.filter((p) => p.reached);
	const times = done.flatMap((p) => (p.readyMs === null ? [] : [p.readyMs]));
	const ended = songsOf(all);
	const okPct = ended.ended ? Math.round((ended.made / ended.ended) * 100) : 0;

	const finishOf = new Map<string, number>();
	for (const a of runs)
		if (a.processingId) finishOf.set(a.processingId, Math.max(finishOf.get(a.processingId) ?? 0, a.finishedAt ?? 0));
	const songs = readySongs(runs, range.fromMs).songs.sort(
		(a, b) => (finishOf.get(b.processingId) ?? 0) - (finishOf.get(a.processingId) ?? 0)
	);
	const split = (s: { waitMs: number; fetchMs: number; stemsMs: number; alignMs: number }): StageSplit => ({
		waitSec: s.waitMs / 1000,
		downloadSec: s.fetchMs / 1000,
		stemsSec: s.stemsMs / 1000,
		lyricsSec: s.alignMs / 1000
	});
	const med = (pick: (s: (typeof songs)[number]) => number) => percentile(songs.map(pick), 50) ?? 0;

	const workers = new Map<string, JobAttempt[]>();
	for (const a of attempts) if (a.workerId) workers.set(a.workerId, [...(workers.get(a.workerId) ?? []), a]);
	const byWorker: WorkerStat[] = [...workers.entries()].map(([workerId, mine]) => {
		const avg = (t: JobKind) =>
			sec(mean(mine.filter((a) => a.jobType === t && a.outcome === 'ready').map((a) => processingMs(a) ?? 0)));
		const rts = mine.filter((a) => a.jobType === 'stems' && a.outcome === 'ready').map(realtimeFactor);
		return {
			workerId,
			name: ctx.nameOf(workerId),
			device: deviceOf(mine[0]!.device),
			jobs: mine.length,
			downloadSec: avg('fetch'),
			stemsSec: avg('stems'),
			lyricsSec: avg('align'),
			stemsSpeed: mean(rts.filter((v): v is number => v !== null)),
			failed: mine.filter((a) => a.outcome !== 'ready').length
		};
	});
	const stemsRt = (d: 'gpu' | 'cpu') =>
		mean(
			ready
				.filter((a) => a.jobType === 'stems' && deviceOf(a.device) === d)
				.map(realtimeFactor)
				.filter((v): v is number => v !== null)
		) ?? 0;

	// The Failures list's rows (`failurePage` over the shown attempts): failed or retried, never a cancel, and no
	// waiting surprise. "Show all {n}", the Failed card and the daily series all count these, so n is the list's (#4906).
	const failedRows = attempts.filter(
		(a) => (a.outcome === 'failed' || a.outcome === 'abandoned') && !ctx.hidden.has(a.mediaId)
	);

	const days: string[] = [];
	for (let t = range.fromMs; t < range.toMs; t += 3_600_000) {
		const d = ctx.dayOf(t);
		if (days[days.length - 1] !== d) days.push(d);
	}
	const daily = days.map((date) => {
		const that = done.filter((p) => ctx.dayOf(p.finishedAt) === date);
		const spans = that.flatMap((p) => (p.readyMs === null ? [] : [p.readyMs]));
		return {
			date,
			made: songsMade(that),
			failed: failedRows.filter((a) => ctx.dayOf(a.finishedAt!) === date).length,
			p50ReadySec: sec(percentile(spans, 50))
		};
	});

	return {
		range: { from: ctx.dayOf(range.fromMs), to: ctx.dayOf(range.toMs - 1) },
		n: attempts.length,
		fresh: made.fresh,
		tooFew: isAnecdote(done.length),
		overview: {
			madeToday: made.today,
			madeWeek: made.week,
			p50ReadySec: sec(percentile(times, 50)) ?? 0,
			p90ReadySec: sec(percentile(times, 90)) ?? 0,
			okPct,
			failedPct: ended.ended ? 100 - okPct : 0,
			made: ended.made,
			songs: ended.ended,
			failedAttempts: failedRows.length
		},
		timeSplit: {
			typical: split({
				waitMs: med((s) => s.waitMs),
				fetchMs: med((s) => s.fetchMs),
				stemsMs: med((s) => s.stemsMs),
				alignMs: med((s) => s.alignMs)
			}),
			last8: songs
				.filter((s) => !ctx.hidden.has(s.mediaId))
				.slice(0, 8)
				.map((s) => ({ ...split(s), mediaId: s.mediaId, title: ctx.titleOf(s.mediaId) })),
			inside: inside(ready)
		},
		byWorker,
		byModel: modelStats(
			ready.filter((a) => isStems(a.jobType) && !!a.model),
			(a) => a.model,
			ctx
		),
		byAsr: modelStats(
			ready.filter((a) => isAlign(a.jobType) && !!a.asrModel),
			(a) => `${a.asrModel}\u0000${a.aligner ?? ''}`,
			ctx
		),
		gpuVsCpu: { gpu: stemsRt('gpu'), cpu: stemsRt('cpu') },
		daily,
		failuresByCause: failures(attempts).map((f) => ({
			cause: f.cause,
			count: f.attempts,
			newestError: f.lastError ?? ''
		}))
	};
}

/** The profile fields an attempt of this step used; the rest are other steps' settings. */
function attemptSettings(a: JobAttempt, step: AttemptRow['jobType']): AttemptSettings {
	const picked: AttemptSettings = {
		concurrency: a.concurrency ?? undefined,
		warmup: step === 'fetch' ? undefined : (a.warmup ?? undefined),
		...(step === 'stems' ? { demucsJobs: a.demucsJobs ?? undefined, warmSeparator: a.warmSeparator ?? undefined } : {}),
		...(step === 'align'
			? {
					vadThreads: a.vadThreads ?? undefined,
					asrCompute: a.asrCompute ?? undefined,
					asrThreads: a.asrThreads ?? undefined,
					asrBatch: a.asrBatch ?? undefined
				}
			: {})
	};
	return Object.fromEntries(Object.entries(picked).filter(([, v]) => v !== undefined));
}

const iso = (ms: number | null) => (ms === null ? undefined : new Date(ms).toISOString());

/** One attempt as `AttemptRow` (D-46). */
export function attemptRow(a: JobAttempt, ctx: Pick<MetricsContext, 'nameOf' | 'titleOf'>): AttemptRow {
	const align = isAlign(a.jobType);
	const stages = attemptStages(a).map((s) => ({ name: s.stage, ms: s.ms }));
	const step = a.jobType === 'fetch' ? 'fetch' : align ? 'align' : 'stems';
	const settings = attemptSettings(a, step);
	const handSet = attemptHandSet(a);
	return {
		id: a.id,
		jobId: a.jobId,
		processingId: a.processingId ?? '',
		mediaId: a.mediaId,
		title: ctx.titleOf(a.mediaId),
		jobType: step,
		kind: a.jobType,
		attempt: a.attempt,
		workerId: a.workerId,
		workerName: a.workerId ? ctx.nameOf(a.workerId) : '',
		device: deviceOf(a.device),
		threads: a.threads,
		...(a.model ? { model: a.model, modelLabel: modelLabel(a.model) } : {}),
		...(align
			? { aligner: a.aligner ?? null, asrModel: a.asrModel, syncMode: a.syncMode as 'word' | 'line' | null }
			: {}),
		enqueuedAt: iso(a.enqueuedAt)!,
		...(a.assignedAt !== null ? { assignedAt: iso(a.assignedAt) } : {}),
		...(a.startedAt !== null ? { startedAt: iso(a.startedAt) } : {}),
		...(a.finishedAt !== null ? { finishedAt: iso(a.finishedAt) } : {}),
		waitedSec: sec(queueWaitMs(a)),
		tookSec: sec(processingMs(a)),
		outcome: a.outcome === 'ready' ? 'ready' : a.outcome === 'abandoned' ? 'retried' : 'failed',
		...(a.error ? { error: capText(a.error, 500) } : {}),
		...(a.outcome === 'failed' ? { reason: classifyError(a.error) } : {}),
		...(stages.length ? { stages } : {}),
		...(Object.keys(settings).length ? { settings } : {}),
		...(handSet ? { handSet: PROFILE_SETTINGS.filter((n): n is ProfileSetting => handSet.includes(n)) } : {})
	};
}

export const FAILURES_PAGE = 50;

const cursorOf = (a: JobAttempt) => Buffer.from(`${a.finishedAt}.${a.id}`).toString('base64url');
function readCursor(c: string): { at: number; id: string } | null {
	const [at, id] = Buffer.from(c, 'base64url').toString().split('.');
	return at && id && Number.isFinite(Number(at)) ? { at: Number(at), id } : null;
}

/** Failed and retried attempts, newest first, a page after `cursor`; null for a cursor this never issued. A row that is
 *  its song's newest attempt, and failed, carries `failureOf`'s answer (song-log.ts `lastFailure`). */
export function failurePage(
	attempts: JobAttempt[],
	cursor: string | null,
	ctx: Pick<MetricsContext, 'nameOf' | 'titleOf'>,
	failureOf: (mediaId: string) => { newestId: string; failure: SongFailure } | null = () => null
): FailurePage | null {
	const after = cursor ? readCursor(cursor) : null;
	if (cursor && !after) return null;
	const rows = attempts
		.filter((a) => a.outcome === 'failed' || a.outcome === 'abandoned')
		.sort((a, b) => b.finishedAt! - a.finishedAt! || (a.id < b.id ? 1 : -1))
		.filter((a) => !after || a.finishedAt! < after.at || (a.finishedAt === after.at && a.id < after.id));
	const page = rows.slice(0, FAILURES_PAGE);
	const songs = new Map<string, ReturnType<typeof failureOf>>();
	const failed = (id: string) => {
		if (!songs.has(id)) songs.set(id, failureOf(id));
		return songs.get(id);
	};
	return {
		items: page.map((a) => {
			const f = failed(a.mediaId);
			return f?.newestId === a.id ? { ...attemptRow(a, ctx), failure: f.failure } : attemptRow(a, ctx);
		}),
		...(rows.length > FAILURES_PAGE ? { next: cursorOf(page[page.length - 1]!) } : {})
	};
}
