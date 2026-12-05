// A-07 Workers' pure parts: the list's order, the summary line (A-06 says the same, R4B-17) and the address a worker
// on another computer connects to. Pure, so the unit tests pin them without a page.
import type { AdminSnapshot, Worker } from '$lib/contract/state';
import { t } from '$lib/copy/en-admin';

const rank = (w: Worker) => (w.status === 'offline' ? 2 : w.device.kind === 'gpu' ? 0 : 1);

/** A-07 §7: online GPU, online CPU, then offline by last seen (newest first), then by name. */
export function sortWorkers(list: readonly Worker[]): Worker[] {
	return [...list].sort(
		(a, b) =>
			rank(a) - rank(b) ||
			(rank(a) === 2 ? Date.parse(b.lastSeen) - Date.parse(a.lastSeen) : 0) ||
			a.name.localeCompare(b.name) ||
			a.id.localeCompare(b.id)
	);
}

/** "3 workers · 1 GPU · 1 offline · 1 being made", plus ", N waiting" when something waits. */
export function workersSummary(list: readonly Worker[], queue: AdminSnapshot['queue']): string {
	const up = list.filter((w) => w.status !== 'offline');
	const gpu = up.filter((w) => w.device.kind === 'gpu').length;
	const made = queue.running.length + queue.waiting.length;
	return t.admin.workers.summary(list.length, gpu, list.length - up.length, made, queue.waiting.length);
}

/** The `ENCORE_CORE_URL` a worker elsewhere needs: the box's join address as a socket, `wss` behind https. */
export function workerCoreUrl(joinUrl: string): string {
	const url = URL.canParse(joinUrl) ? new URL(joinUrl) : null;
	if (!url) return '';
	return `${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}/ws?role=worker`;
}
