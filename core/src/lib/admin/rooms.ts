// A-19 Rooms: the host row's lock line, in the room's own control order.
import { ROOM_CONTROLS, type HostState } from '$lib/contract';
import { t } from '$lib/copy/en-admin';

const r = t.admin.rooms;

/** "Skip, Settings locked", "Everything locked", or undefined when the host locked nothing. */
export function lockLine(host: Pick<HostState, 'locks' | 'all'>): string | undefined {
	if (host.all) return r.lockAll;
	const locked = ROOM_CONTROLS.filter((c) => host.locks.includes(c));
	return locked.length ? r.locks(locked.map((c) => r.control[c])) : undefined;
}
