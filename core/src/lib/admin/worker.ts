// A-08 Worker detail's pure parts: whether turning a job off here leaves the box without it (R4B-02's confirm), and
// the offline banner's clock. Pure, so the unit tests pin them without a page.
import type { JobType, Worker } from '$lib/contract/state';

/** True when `id` is online and does `job`, and no other online worker does: turning it off blocks new songs. */
export function lastOnlineFor(workers: readonly Worker[], id: string, job: JobType): boolean {
	const online = (w: Worker) => w.status !== 'offline';
	const me = workers.find((w) => w.id === id);
	if (!me || !online(me) || !me.does[job]) return false;
	return !workers.some((w) => w.id !== id && online(w) && w.does[job]);
}

/** "22:05" for the banner's "Offline since …", in the admin's own clock. */
export const clockOf = (iso: string, locale?: string): string =>
	new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
