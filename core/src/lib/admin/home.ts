// A-06 Admin home: what each Needs you item, At a glance row and The box fact says (admin.js:420-530). Pure, so the
// page only draws it; the items themselves are the server's (D-11, D-13, D-14, D-48), never worked out here.
import type { AdminSnapshot, JobType, NeedsYouItem, Worker } from '$lib/contract/state';
import { SEPARATOR_ENGINES } from '$lib/contract';
import { t } from '$lib/copy/en-admin';
import { agoText } from './parts/ago';
import { failLine } from './fail';
import type { Pulse } from './pulse';

type CheckId = 'make' | 'space' | 'join';
export type Level = 'ok' | 'warn' | 'no' | 'info';

/** One fix button: a link (`href`, a route the page resolves) or Mark as seen. */
export type Fix = { kind: 'link'; label: string; href: string } | { kind: 'seen'; label: string };

export interface NeedsRow {
	id: string;
	level: Level;
	title: string;
	line: string;
	fixes: Fix[];
	/** The room-level box warning it is (decision 2), so it can be hidden on phones. */
	checkId?: CheckId;
}

/** §5's order: no maker, each worker's problem (offline or model missing, in the workers' order, as admin.js
 *  `checks`), storage, http, TV extras, failed songs, asks, reports. */
const ORDER: Record<NeedsYouItem['kind'], number> = {
	'no-worker': 0,
	blocked: 0,
	'worker-offline': 1,
	'worker-offline-many': 1,
	'model-missing': 1,
	'storage-low': 3,
	'plain-http': 4,
	'tv-extra-off': 5,
	'failed-song': 6,
	ask: 7,
	reports: 8
};

const JOBS: readonly JobType[] = ['fetch', 'stems', 'align'];

const stemLabel = (id: string) => SEPARATOR_ENGINES.flatMap((e) => e.models).find((m) => m.id === id)?.label ?? id;

const str = (v: string | number | undefined) => (v === undefined ? '' : String(v));

/** The extra's name for its `label` copy key (`admin.tvExtras.key.{name}.label`, D-48); never the key itself. */
const extraName = (labelKey: string) =>
	t.admin.tvExtras.key[/^admin\.tvExtras\.key\.(\w+)\.label$/.exec(labelKey)?.[1] ?? '']?.label ??
	t.admin.tvExtras.someExtra;

export interface NeedsInput {
	needsYou: readonly NeedsYouItem[];
	workers: readonly Worker[];
	storage: AdminSnapshot['storage'] | null;
	openReports: number;
	now: number;
	/** First run shows: its step 1 already says no worker is connected, so Needs you doesn't (#4082). */
	firstRun?: boolean;
}

const offline = (i: NeedsYouItem) => i.kind === 'worker-offline' || i.kind === 'worker-offline-many';

/** Each Needs you row, in §5's order. A seen ask leaves (D-14); a blocked item is one row per job type. */
export function needsRows(b: NeedsInput): NeedsRow[] {
	const n = t.admin.home.needs;
	const workerHref = (id: string) => `/admin/workers/${encodeURIComponent(id)}`;
	// A worker's row sits where the worker does in the list; one not in it (or "several offline") comes first.
	const at = (i: NeedsYouItem) => b.workers.findIndex((w) => w.name === i.params.name);
	const items = [...b.needsYou]
		// An offline worker's own row already says no worker is up (#5202).
		.filter((i) => !i.seen && !(i.kind === 'no-worker' && (b.firstRun || b.needsYou.some(offline))))
		.sort((x, y) => ORDER[x.kind] - ORDER[y.kind] || (ORDER[x.kind] === 1 ? at(x) - at(y) : 0));
	const rows = items.flatMap((i): NeedsRow[] => {
		const p = i.params;
		switch (i.kind) {
			case 'no-worker':
				return [
					{
						id: i.id,
						level: 'no',
						title: n.noWorker.title,
						line: '',
						fixes: [{ kind: 'link', label: n.noWorker.fix, href: '/admin/workers' }],
						checkId: 'make'
					}
				];
			case 'blocked': {
				const jobs = str(p.jobs)
					.split(',')
					.map((j) => j.trim())
					.filter((j): j is JobType => (JOBS as string[]).includes(j));
				return jobs.map((j) => ({
					id: `${i.id}-${j}`,
					level: 'no',
					title: n.blocked.title(t.admin.queue.jobs[j]),
					line: n.blocked.line,
					fixes: [{ kind: 'link', label: n.blocked.fix, href: '/admin/workers' }],
					checkId: 'make'
				}));
			}
			case 'worker-offline': {
				const id = i.id.replace(/^worker-offline-/, '');
				const w = b.workers.find((x) => x.id === id);
				const name = str(p.name) || w?.name || id;
				return [
					{
						id: i.id,
						level: 'warn',
						title: n.offline.title(name),
						line: n.offline.line(agoText(w?.lastSeen ?? i.at, b.now)),
						fixes: [{ kind: 'link', label: n.offline.fix(name), href: workerHref(id) }]
					}
				];
			}
			case 'worker-offline-many':
				return [
					{
						id: i.id,
						level: 'warn',
						title: n.offlineMany.title(Number(p.n)),
						line: n.offlineMany.line(str(p.names), Number(p.more) || 0),
						fixes: [{ kind: 'link', label: n.offlineMany.fix, href: '/admin/workers' }]
					}
				];
			case 'model-missing': {
				const id = i.id.replace(/^model-missing-/, '');
				return [
					{
						id: i.id,
						level: 'warn',
						title: n.missing.title(str(p.name)),
						line: n.missing.line(stemLabel(str(p.model))),
						fixes: [{ kind: 'link', label: n.missing.fix, href: workerHref(id) }]
					}
				];
			}
			case 'storage-low':
				return [
					{
						id: i.id,
						level: 'no',
						title: n.storage.title,
						line: n.storage.line((b.storage?.freeGb ?? 0).toFixed(1), b.storage?.stopGb ?? 0),
						fixes: [{ kind: 'link', label: n.storage.fix, href: '/admin/storage' }],
						checkId: 'space'
					}
				];
			case 'plain-http':
				return [
					{
						id: i.id,
						level: 'warn',
						title: n.http.title,
						line: n.http.line,
						fixes: [{ kind: 'link', label: n.http.fix, href: '/admin/network' }],
						checkId: 'join'
					}
				];
			case 'tv-extra-off':
				return [
					{
						id: i.id,
						level: 'warn',
						title: t.admin.tvExtras.autoOff(extraName(str(p.extra))),
						line: t.admin.tvExtras.autoOffSub(str(p.screen), str(p.time)),
						fixes: [{ kind: 'link', label: n.tvExtraOff.fix, href: '/admin/tv-extras' }]
					}
				];
			case 'failed-song': {
				const f = n.failed;
				const song = str(p.song);
				return [
					{
						id: i.id,
						level: 'info',
						title: f.title(song),
						line: failLine({
							job: str(p.job),
							worker: str(p.worker),
							reason: str(p.reason),
							...(p.singer ? { singer: str(p.singer) } : {}),
							...(p.swap ? { swap: str(p.swap) } : {})
						}),
						fixes: [{ kind: 'link', label: f.fix, href: `/admin/metrics/${encodeURIComponent(str(p.mediaId))}` }]
					}
				];
			}
			case 'ask': {
				const check = i.checkId ? t.admin.home.check[i.checkId] : '';
				const ago = agoText(i.at, b.now);
				return [
					{
						id: i.id,
						level: 'info',
						title: n.ask.title(str(p.name) || n.someone, check),
						line: ago.charAt(0).toUpperCase() + ago.slice(1),
						fixes: [
							{ kind: 'link', label: n.ask.fix, href: '/admin/workers' },
							{ kind: 'seen', label: n.ask.seen }
						]
					}
				];
			}
			case 'reports':
				return [reportsRow(Number(p.n) || b.openReports)];
		}
	});
	// shortcut: the server sends no `reports` item until D-29's source lands; the snapshot's count stands in.
	if (b.openReports && !items.some((i) => i.kind === 'reports')) rows.push(reportsRow(b.openReports));
	return rows;
}

function reportsRow(count: number): NeedsRow {
	const r = t.admin.home.needs.reports;
	return {
		id: 'reports',
		level: 'info',
		title: r.title(count),
		line: '',
		fixes: [{ kind: 'link', label: r.fix, href: '/admin/library/reports' }]
	};
}

export interface GlanceRow {
	level: 'ok' | 'warn' | 'no' | 'info';
	text: string;
}

/** §5 At a glance: the Workers, Being made and Failed today rows' chips. */
export function glance(
	p: Pulse,
	blocked: readonly JobType[],
	queue: AdminSnapshot['queue']
): { workers: GlanceRow; making: GlanceRow; failed: GlanceRow } {
	const g = t.admin.home.glance;
	// Better stems on a ready song is not a song being made (#6077).
	const making = (jobs: AdminSnapshot['queue']['running']) => jobs.filter((j) => j.kind !== 'stems-upgrade').length;
	const running = making(queue.running);
	const waiting = making(queue.waiting);
	const bl = p.all > 0 && blocked.length > 0;
	const held = bl && waiting > 0;
	return {
		workers: {
			level: bl ? 'no' : p.offline || p.missing ? 'warn' : 'ok',
			text: g.online(p.up, p.all) + (bl ? g.cantMake : p.missing ? g.modelMissing : '')
		},
		making: held
			? { level: 'no', text: g.onHold(running, waiting) }
			: { level: 'info', text: g.running(running, waiting) },
		failed: p.failed ? { level: 'warn', text: g.failedN(p.failed) } : { level: 'ok', text: g.none }
	};
}

/** The hidden-on-phones record for a row's box warning, if any. */
export const hiddenFor = (hidden: AdminSnapshot['hidden'], checkId?: CheckId) =>
	checkId ? hidden.find((h) => h.checkId === checkId) : undefined;

/** "Hidden on phones by {name} ({role})" for one record. */
export const hiddenTag = (h: AdminSnapshot['hidden'][number]) =>
	t.admin.home.hiddenTag(h.byName || t.admin.home.needs.someone, t.admin.role[h.role]);

/** First run's step states: a step is Done when its condition holds (a worker connected, a test passed this boot).
 *  shortcut: the snapshot carries no join check, so step 4 stays To do until D-45 adds it. */
export function firstRun(workers: readonly Worker[]) {
	const connected = workers.some((w) => w.status !== 'offline');
	const tested = workers.some((w) => w.lastTest?.ok);
	// Step 3 tests the first worker that is up.
	const testable = workers.find((w) => w.status !== 'offline')?.id ?? null;
	return { connected, tested, testable, done: [connected, tested].filter(Boolean).length };
}

/** First run stays until a worker is up and has passed a test, on a box that has made no song yet (#5196). */
export const showsFirstRun = (workers: readonly Worker[], songsMade: boolean): boolean =>
	!songsMade && firstRun(workers).done < 2;
