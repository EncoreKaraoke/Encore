// D-16: the filter `GET /api/admin/metrics` and `…/metrics/failures` share (`from,to` local dates or `days`, `worker?`,
// `model?`, `jobType?`), and the names, titles and hidden songs their rows are read with.
import { clampDays, songDisplay, type JobAttempt } from '../../contract';
import type { getApp } from '../app';
import { secretMediaFor } from '../realtime/surprise';
import { localDay, type MetricsContext } from './admin-metrics';
import type { AskedBy } from './song-log';

const DAY_MS = 86_400_000;
const KINDS: readonly JobAttempt['jobType'][] = [
	'fetch',
	'stems',
	'align',
	'stems-upgrade',
	'stems-remake',
	'align-remake',
	'shift'
];
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface MetricsFilter {
	fromMs: number;
	toMs: number;
	workerId?: string;
	model?: string;
	jobType?: JobAttempt['jobType'];
}

const midnight = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();

/** `metrics.csv`'s file name, A-23 §6's as the page names it (`csvName`): `encore-attempts-{days}d[-{worker}][-{model}]
 *  [-{jobType}].csv`; a `from`/`to` range reads `{from}-{to}` in its place. Only `[\w.-]` reaches the header. */
export function csvFileName(url: URL, filter: MetricsFilter): string {
	const span =
		url.searchParams.get('from') !== null
			? `${localDay(filter.fromMs)}-${localDay(filter.toMs - 1)}`
			: `${Math.round((filter.toMs - 1 - filter.fromMs) / DAY_MS)}d`;
	const name = [span, filter.workerId, filter.model, filter.jobType].filter(Boolean).join('-');
	return `encore-attempts-${name.replace(/[^\w.-]/g, '_')}.csv`;
}

/** The filter, or the reason it is a 400. `to` is inclusive; without `from` and `to`, the last `days` (7). */
export function metricsFilter(url: URL, now: number): MetricsFilter | string {
	const q = url.searchParams;
	const from = q.get('from');
	const to = q.get('to');
	let fromMs: number;
	let toMs: number;
	if (from !== null || to !== null) {
		const f = DATE.exec(from ?? '');
		const t = DATE.exec(to ?? '');
		if (!f || !t) return 'from and to must both be YYYY-MM-DD';
		fromMs = midnight(+f[1]!, +f[2]!, +f[3]!);
		toMs = midnight(+t[1]!, +t[2]!, +t[3]! + 1);
		if (!(fromMs < toMs)) return 'from must not be after to';
	} else {
		toMs = now + 1;
		fromMs = now - clampDays(q.get('days'), { fallback: 7, max: 180 }) * DAY_MS;
	}
	const out: MetricsFilter = { fromMs, toMs };
	for (const key of ['worker', 'model'] as const) {
		const v = q.get(key);
		if (v === null || v === '') continue;
		if (v.length > 128) return `${key} is too long`;
		if (key === 'worker') out.workerId = v;
		else out.model = v;
	}
	const jobType = q.get('jobType');
	if (jobType) {
		if (!KINDS.includes(jobType as JobAttempt['jobType'])) return 'unknown jobType';
		out.jobType = jobType as JobAttempt['jobType'];
	}
	return out;
}

/** Who asked for a job, when a singer did: the one `fail.admin` says kept their spot (A-23, A-24). */
export function askedBy(app: ReturnType<typeof getApp>): AskedBy {
	return (jobId) => {
		const singerId = app.jobs.byId(jobId)?.singerId;
		const singer = singerId ? app.singers.byId(singerId) : null;
		return singer ? { singerId: singer.id, name: singer.displayName } : null;
	};
}

/** Worker names from the saved workers, titles from the library, and the waiting surprises nobody is to see named. */
export function metricsContext(app: ReturnType<typeof getApp>): MetricsContext {
	const entries = app.state?.entries ?? [];
	return {
		nameOf: (id) => app.savedWorkers.get(id)?.name ?? id,
		titleOf: (id) => {
			const m = app.mediaById.get(id) ?? app.media.byId(id);
			return m ? songDisplay(m).title : '';
		},
		hidden: secretMediaFor(entries, undefined),
		dayOf: localDay
	};
}
