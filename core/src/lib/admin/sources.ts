// A-15 Sources (#2093): what the page reads off `SourcesInfo`. Pure, so the unit tests pin it.
import type { SourcesInfo } from '$lib/contract/admin-http';
import { t } from '$lib/copy/en-admin';

type EnvKey = SourcesInfo['env'][number]['key'];
const so = t.admin.sources;

/** A worker as the env rows name it. */
export interface EnvWorker {
	id: string;
	name: string;
	offline: boolean;
}

/** One "Set on each worker" row: its value, or "Differs" with one line per worker. */
export interface EnvRow {
	label: string;
	keys: EnvKey[];
	help?: string;
	value: string;
	lines: { id: string; text: string }[];
}

const PROVIDERS: EnvKey[] = ['ENCORE_LRCMUX_URL', 'ENCORE_LRCLIB_URL'];
const ROWS: { label: string; keys: EnvKey[]; help?: string }[] = [
	{ label: so.env.annotate, keys: ['ENCORE_ANNOTATE'] },
	{ label: so.env.offline, keys: ['ENCORE_OFFLINE'], help: so.env.offlineHelp },
	{ label: so.env.providers, keys: PROVIDERS }
];

/** What one worker runs with for a row's keys; null while it hasn't reported them. */
function workerValue(keys: EnvKey[], raw: (k: EnvKey) => string | null | undefined): string | null {
	const vals = keys.map((k) => raw(k) ?? null);
	if (vals.every((v) => v === null)) return null;
	if (keys === PROVIDERS) {
		const set = vals.filter((v): v is string => !!v?.trim()).map((v) => v.trim());
		return set.length ? set.join(', ') : so.env.defaults;
	}
	return /^(1|true|yes|on)$/i.test(vals[0]?.trim() ?? '') ? so.env.on : so.env.off;
}

/** The three rows. Workers that agree show one value; when they don't, "Differs" and "{worker}: {value}" each. */
export function envRows(info: SourcesInfo, workers: EnvWorker[]): EnvRow[] {
	return ROWS.map((row) => {
		const per = workers.map((w) => ({
			w,
			v: workerValue(row.keys, (k) => info.env.find((e) => e.key === k)?.perWorker[w.id])
		}));
		const known = new Set(per.flatMap((p) => (p.v === null ? [] : [p.v])));
		if (known.size <= 1) return { ...row, value: [...known][0] ?? so.env.unknown, lines: [] };
		const name = (w: EnvWorker) => (w.offline ? `${w.name} ${so.env.offlineWorker}` : w.name);
		return {
			...row,
			value: so.env.differs,
			lines: per.map((p) => ({ id: p.w.id, text: `${name(p.w)}: ${p.v ?? so.env.unknown}` }))
		};
	});
}

/** "Stage GPU and Kitchen laptop": up to 3 names, then "and {n} more" (§11). */
export const workerNames = (names: string[]): string => so.names(names.slice(0, 3), Math.max(0, names.length - 3));
