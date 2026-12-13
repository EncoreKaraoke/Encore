// 00-shell §5.2, §2 ADM-SH-05/06 and §5.4: one read of the box for the pill, the drawer, the nav badges and the tab
// dots, and one job's queue line. Pure, from the AdminStore's fields, so every fixture state is a unit test.
import type { AdminSnapshot, JobBrief, JobType, Worker } from '$lib/contract/state';
import { t } from '$lib/copy/en-admin';
import { agoText } from './parts/ago';

export type PulseInput = Pick<
	AdminSnapshot,
	'workers' | 'blocked' | 'queue' | 'needsYou' | 'failedToday' | 'openReports' | 'tvExtras'
> & { storage: AdminSnapshot['storage'] | null; box: AdminSnapshot['box'] | null };

/** The AdminStore's fields as pulse() reads them; a store's `$state` fields don't spread, so they're named here. */
export const inputOf = (s: Omit<PulseInput, 'workers'> & { workerList: Worker[] }): PulseInput => ({
	workers: s.workerList,
	blocked: s.blocked,
	queue: s.queue,
	needsYou: s.needsYou,
	failedToday: s.failedToday,
	openReports: s.openReports,
	tvExtras: s.tvExtras,
	storage: s.storage,
	box: s.box
});

export type Level = 'ok' | 'warn' | 'no';

export interface Pulse {
	level: Level;
	line1: string;
	line2: string;
	/** The one-line pill: on the Status tab, and at 130 % text (R2-19). */
	short: string;
	label: string;
	up: number;
	all: number;
	offline: number;
	missing: number;
	running: number;
	waiting: number;
	failed: number;
}

/** A worker that is up but can't run its models (D-15's `problem`): the prototype's "model missing". A problem with
 *  words of its own ("out of disk") is that problem, said in them (#5202). */
export const missingModel = (w: Pick<Worker, 'status' | 'problem'>) => w.status === 'problem' && !w.problem;

export function pulse(b: PulseInput): Pulse {
	const p = t.admin.pulse;
	const all = b.workers.length;
	const up = b.workers.filter((w) => w.status !== 'offline');
	const offline = all - up.length;
	const missing = up.filter(missingModel).length;
	const running = b.queue.running.length;
	const waiting = b.queue.waiting.length;
	const failed = b.failedToday.attempts;
	const low = !!b.storage?.low;
	const http = !!b.box && !b.box.https;
	// With no worker at all nothing is "blocked" (admin.js:145): "No worker connected" and its Needs you item say it.
	const blocked = all ? b.blocked.length : 0;
	const level: Level = !up.length || blocked || low ? 'no' : offline || missing || failed || http ? 'warn' : 'ok';
	const line1 = !all
		? p.noWorker
		: blocked
			? p.blocked
			: (running ? p.making(running) : p.nothing) +
				(offline ? p.offline(offline) : '') +
				(missing ? p.missing(missing) : '') +
				(low ? p.storageLow : '');
	// With no worker, "0 of 0 workers up" repeats "No worker connected".
	const line2 = p.line2(waiting, failed) + (all ? p.workersUp(up.length, all) : '');
	const asks = b.needsYou.filter((i) => i.level === 'warn' || i.level === 'no');
	const check = asks.length;
	// With no worker the pill says so, not "1 to check" (#4082's first run), and still counts the rest. With workers
	// but none up nothing is "blocked", yet songs still can't be made (§9 AT5).
	const more = asks.filter((i) => i.kind !== 'no-worker').length;
	const short = !all
		? more
			? p.noWorkerAnd(more)
			: p.noWorker
		: (blocked || !up.length ? p.cantMake : '') + (check ? p.toCheck(check) : running ? p.making(running) : p.allGood);
	return {
		level,
		line1,
		line2,
		short,
		// The name holds whichever line the pill shows, each as one run (SC 2.5.3, #5154): `short` on the Status tab and
		// at 130 %, line 1 then line 2 elsewhere. With no worker and more to check, `short` is line 1 and the count.
		label: p.label(short !== line1 ? `${short}. ${line1}` : short, line2),
		up: up.length,
		all,
		offline,
		missing,
		running,
		waiting,
		failed
	};
}

export type NavRow = keyof typeof t.admin.shell.rows;
export type Badge = { level: 'no' | 'warn'; text: string };
const autoOff = (b: PulseInput) => b.tvExtras.state.some((s) => s.status === 'auto-off');

/** ADM-SH-05: the left nav's badges, by row. */
export function badgesOf(b: PulseInput, p: Pulse = pulse(b)): Partial<Record<NavRow, Badge>> {
	const w = t.admin.shell.badge;
	const out: Partial<Record<NavRow, Badge>> = {};
	if (b.blocked.length && p.all) out.workers = { level: 'no', text: w.cantMake };
	else if (p.offline + p.missing) out.workers = { level: 'warn', text: w.toCheck(p.offline + p.missing) };
	if (b.openReports) out.library = { level: 'warn', text: w.reports(b.openReports) };
	if (b.storage?.low) out.storage = { level: 'no', text: w.low };
	if (b.box && !b.box.https) out.network = { level: 'warn', text: w.http };
	if (autoOff(b)) out.tvExtras = { level: 'warn', text: w.turnedOff };
	return out;
}

export type Tab = 'status' | 'box' | 'songs' | 'more';

/** ADM-SH-06: each tab's dot, as the visually-hidden words after its label. */
export function dotsOf(b: PulseInput, p: Pulse = pulse(b)): Partial<Record<Exclude<Tab, 'status'>, string>> {
	const d = t.admin.shell.dot;
	const out: Partial<Record<Exclude<Tab, 'status'>, string>> = {};
	if (b.blocked.length && p.all) out.box = d.cantMake;
	else if (p.offline + p.missing) out.box = d.toCheck(p.offline + p.missing);
	if (b.openReports) out.songs = d.reports;
	if (b.storage?.low || (b.box && !b.box.https) || autoOff(b)) out.more = d.needsYou;
	return out;
}

export interface QueueLine {
	sub: string;
	chip: { kind: 'warn' | 'info' | 'no' | 'off'; text: string };
	running: boolean;
}

/** §5.4: where one job is, or why it waits. `whyText` is the server's own line for a plain wait. */
export function queueLine(
	j: JobBrief & { whyText?: string },
	workers: readonly Worker[],
	blocked: readonly JobType[],
	/** A stage with no progress says when it started instead (#5202); A-23 says it on its own line, so passes none. */
	now?: number
): QueueLine {
	const q = t.admin.queue;
	const type = j.kind.split('-')[0] as JobType;
	const w = workers.find((x) => x.id === j.workerId);
	const name = w?.name ?? j.workerId ?? '';
	if (j.status === 'running') {
		const pct = j.pct ?? 0;
		const who = !pct && now !== undefined ? q.started(name, agoText(j.since, now)) : name;
		return w && !w.does[type]
			? { sub: q.finishing(who, pct), chip: { kind: 'warn', text: q.chip.finishing }, running: true }
			: { sub: q.running(who, pct), chip: { kind: 'info', text: q.chip.running }, running: true };
	}
	if (blocked.includes(type) || !workers.some((x) => x.status !== 'offline'))
		return { sub: q.onHold(q.jobs[type]), chip: { kind: 'no', text: q.chip.onHold }, running: false };
	return { sub: j.whyText ?? '', chip: { kind: 'off', text: q.chip.waiting }, running: false };
}
