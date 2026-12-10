// A-24 Song making log (#2100): one song's attempts as runs, newest first, and what each attempt's cells say. Pure, so
// the page only draws it (admin.js:1134-1164).
import type { AttemptRow } from '$lib/contract';
import { t } from '$lib/copy/en-admin';
import { dots } from '$lib/copy/sep';

export interface Run {
	key: string;
	/** 1 is the song's first run. */
	n: number;
	/** Oldest attempt first. */
	attempts: AttemptRow[];
	startedAt: string;
	/** Ready, from the first pick to the last step, in seconds; null when the run didn't reach ready. */
	readySec: number | null;
}

const ms = (iso: string | undefined) => (iso ? Date.parse(iso) : NaN);

/** The run reached ready: the last try of each step it has is ready, and it split the voice or timed the lyrics
 *  (admin.js `reached`; a Re-make runs only the step it re-makes). */
export function reached(list: readonly AttemptRow[]): boolean {
	const last = new Map<string, AttemptRow>();
	for (const a of list) if ((last.get(a.jobType)?.attempt ?? 0) < a.attempt) last.set(a.jobType, a);
	return (last.has('stems') || last.has('align')) && [...last.values()].every((a) => a.outcome === 'ready');
}

/** The run is over: it reached ready, or its newest try gave up (`failed`, not `retried`). A job in the queue for the
 *  song is then a new run, as a Re-make always is (a fresh `processingId`), not this one going on (#4903). */
export function runEnded(run: Run): boolean {
	return run.readySec !== null || run.attempts.at(-1)?.outcome === 'failed';
}

/** The attempts grouped by `processingId`, newest run first; an attempt from before runs is its own. */
export function runsOf(attempts: readonly AttemptRow[]): Run[] {
	const groups: { key: string; list: AttemptRow[] }[] = [];
	for (const a of attempts) {
		const key = a.processingId || `attempt-${a.id}`;
		const g = groups.find((x) => x.key === key);
		if (g) g.list.push(a);
		else groups.push({ key, list: [a] });
	}
	const byTime = (a: AttemptRow, b: AttemptRow) => ms(a.enqueuedAt) - ms(b.enqueuedAt) || a.attempt - b.attempt;
	const runs = groups.map((g) => ({ key: g.key, list: [...g.list].sort(byTime) }));
	runs.sort((a, b) => ms(a.list[0]!.enqueuedAt) - ms(b.list[0]!.enqueuedAt));
	return runs
		.map((r, i) => {
			const start = ms(r.list[0]!.enqueuedAt);
			const end = Math.max(...r.list.map((a) => ms(a.finishedAt)));
			return {
				key: r.key,
				n: i + 1,
				attempts: r.list,
				startedAt: r.list[0]!.enqueuedAt,
				readySec: reached(r.list) && end >= start ? (end - start) / 1000 : null
			};
		})
		.reverse();
}

/** "Stage GPU · GPU, 8 threads" (R4B-20). */
export function workerCell(a: AttemptRow): string {
	return t.admin.log.workerCell(a.workerName || (a.workerId ?? ''), t.admin.parts.device[a.device], a.threads);
}

/** The worker cell's second line, one group per engine: "demucs 2 jobs by hand, loaded per song", "whisper int8,
 *  8 threads, batch 4 by hand". An unmarked value was picked; jobs at once shows only above 1, the warm-up only
 *  when it did not run (that step paid its model loads), and a first-line
 *  setting set by hand gets a short tail ("threads by hand"). Null when there is nothing to say: a download at one
 *  job, or a worker too old to send its profile. */
export function settingsLine(a: AttemptRow): string | null {
	const s = t.admin.log.set;
	const v = a.settings ?? {};
	const hand = new Set<string>(a.handSet ?? []);
	const mark = (text: string, name: keyof typeof v) => (hand.has(name) ? s.byHand(text) : text);
	const group = (...p: (string | false)[]) => p.filter(Boolean).join(', ');
	const demucs = group(
		v.demucsJobs !== undefined && mark(s.jobs(v.demucsJobs), 'demucsJobs'),
		v.warmSeparator !== undefined && mark(v.warmSeparator ? s.keptLoaded : s.perSong, 'warmSeparator')
	);
	const whisper = group(
		v.asrCompute !== undefined && mark(v.asrCompute, 'asrCompute'),
		v.asrThreads !== undefined && mark(s.threads(v.asrThreads), 'asrThreads'),
		v.asrBatch !== undefined && mark(s.batch(v.asrBatch), 'asrBatch')
	);
	const first = a.jobType === 'fetch' ? [] : (['device', 'backend', 'threads'] as const).filter((n) => hand.has(n));
	const parts = [
		v.concurrency !== undefined && v.concurrency > 1 && mark(s.atOnce(v.concurrency), 'concurrency'),
		v.warmup === false && mark(s.noWarmup, 'warmup'),
		demucs && s.demucs(demucs),
		v.vadThreads !== undefined && mark(s.vad(s.threads(v.vadThreads)), 'vadThreads'),
		whisper && s.whisper(whisper),
		first.length > 0 && s.byHand(first.map((n) => s.names[n]).join(', '))
	];
	return parts.some(Boolean) ? dots(...parts) : null;
}

/** The model cell: a friendly name, and for lyrics the aligner's id, which the page breaks only at `_` (R4B-20). */
export function modelCell(a: AttemptRow): { label: string; id?: string } {
	const l = t.admin.log;
	if (a.jobType === 'fetch') return { label: l.download };
	if (a.jobType === 'stems') return { label: a.modelLabel ?? a.model ?? t.admin.metrics.who.notRecorded };
	const mode = a.syncMode === 'line' ? l.lines : l.forced;
	const aligner = a.aligner ? (l.aligners[a.aligner] ?? a.aligner) : t.admin.metrics.who.notRecorded;
	const label = l.align(a.asrModel ?? t.admin.metrics.who.notRecorded, mode, aligner);
	return a.aligner ? { label, id: a.aligner } : { label };
}

// vite.config.ts `define`: true in dev and fixture builds only, so other builds drop the fixture import below.
declare const __ENCORE_FIXTURES__: boolean | undefined;

/** A fixture build's `?state=nolog` (00-shell §7): the song reads as made before the job log. Always false in a
 *  real build. */
export async function fixtureNoLog(search: URLSearchParams): Promise<boolean> {
	if (typeof __ENCORE_FIXTURES__ === 'undefined' || !__ENCORE_FIXTURES__ || !search.has('state')) return false;
	const { adminStatesOf } = await import('./fixtures');
	return adminStatesOf(search).includes('nolog');
}

/** A long id split after each `_`, for a `<wbr>` between the parts. */
export const idBreaks = (id: string): string[] => id.split(/(?<=_)/);
