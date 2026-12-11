// A-23 Processing metrics (#2099): the filter as the page's query and as the API's, and the CSV's file name.
import type { JobKind } from '$lib/contract';

export const RANGES = [1, 7, 30] as const;
export type Range = (typeof RANGES)[number];
export const JOB_KINDS: readonly JobKind[] = [
	'fetch',
	'stems',
	'align',
	'stems-upgrade',
	'stems-remake',
	'align-remake',
	'shift'
];

export interface MetricsQuery {
	days: Range;
	worker: string | null;
	model: string | null;
	type: JobKind | null;
}

/** The page's `?days=&worker=&model=&type=`; anything else reads as its default (7 days, all). */
export function readQuery(q: URLSearchParams): MetricsQuery {
	const days = Number(q.get('days'));
	const type = q.get('type');
	return {
		days: (RANGES as readonly number[]).includes(days) ? (days as Range) : 7,
		worker: q.get('worker') || null,
		model: q.get('model') || null,
		type: type && (JOB_KINDS as readonly string[]).includes(type) ? (type as JobKind) : null
	};
}

/** The page's own query for `q` (replaceState keeps it, so a reload or a shared link has the filters). */
export function pageQuery(q: MetricsQuery): string {
	const p = new URLSearchParams({ days: String(q.days) });
	if (q.worker) p.set('worker', q.worker);
	if (q.model) p.set('model', q.model);
	if (q.type) p.set('type', q.type);
	return `?${p}`;
}

/** D-16's query for `q`, `days` overridden (the phone's charts read at least a week). */
export function apiQuery(q: MetricsQuery, days: number = q.days): string {
	const p = new URLSearchParams({ days: String(days) });
	if (q.worker) p.set('worker', q.worker);
	if (q.model) p.set('model', q.model);
	if (q.type) p.set('jobType', q.type);
	return `?${p}`;
}

/** A-23 §6: `encore-attempts-{days}d[-{worker}][-{model}][-{type}].csv`. */
export const csvName = (q: MetricsQuery): string =>
	`encore-attempts-${[`${q.days}d`, q.worker, q.model, q.type].filter(Boolean).join('-')}.csv`;

/** How many of worker, model and job type are set (the phone's "More filters (k on)"). */
export const filtersOn = (q: MetricsQuery): number => [q.worker, q.model, q.type].filter(Boolean).length;
