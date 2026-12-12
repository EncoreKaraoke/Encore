// What a /ws socket carries, for every role's module (docs/SERVER.md#the-socket-protocol). Relative imports only:
// server.ts loads this, and `$lib` does not resolve in the runtime image.

import type { ServerWebSocket } from 'bun';
import type { TvShow } from '../../contract';
import type { PhoneRoom, TvSnapshot } from '../../contract/state';
import type { PersonRef } from '../../contract/roles';
import type { createFrameCoalescer } from '../realtime/frame-coalescer';
import type { SnapshotPacer } from '../realtime/ring';

/** The singer a socket stands for, from its cookie's: none for a TV (#2320), so a /tv in a browser that also joined as a
 *  guest is no viewer and counts nobody as here. */
export const socketSingerId = (role: string, cookieSinger: string | undefined): string | undefined =>
	role === 'tv' ? undefined : cookieSinger;

const SOCKET_ROLES = ['phone', 'tv', 'admin', 'worker'] as const;

/** A `/ws` upgrade's `?role=`: none is a phone, as it always was; any other value is not a socket core serves, and is
 *  refused at the upgrade rather than read as a phone (#4664). */
export const socketRole = (raw: string | null): (typeof SOCKET_ROLES)[number] | null =>
	raw === null
		? 'phone'
		: (SOCKET_ROLES as readonly string[]).includes(raw)
			? (raw as (typeof SOCKET_ROLES)[number])
			: null;

/** D-37: a song waits in its intro only while one of its singers holds a phone that shows Start, and some TV socket
 *  shows the intro (T-03; any one counts, a copy or a removed screen too), so an old /tv room starts songs at once.
 *  shortcut: the TV half goes with the TV switch (#2154), when every TV is the new one. */
export function showsStartIn(
	sockets: Iterable<{ data: Pick<SocketData, 'role' | 'singerId' | 'showsStart'> }>,
	ids: string[]
): boolean {
	let phone = false;
	let tv = false;
	for (const { data } of sockets) {
		if (!data.showsStart) continue;
		if (data.role === 'tv') tv = true;
		else if (data.singerId && ids.includes(data.singerId)) phone = true;
	}
	return phone && tv;
}

/** #5161: the TV half alone. Some TV shows T-03, so a singer whose phone shows no Start can still be called by name. */
export function tvShowsIntroIn(sockets: Iterable<{ data: Pick<SocketData, 'role' | 'showsStart'> }>): boolean {
	for (const { data } of sockets) if (data.role === 'tv' && data.showsStart) return true;
	return false;
}

// SocketData.roomId/singerId resolve at WS upgrade from the session cookie, NEVER a client claim; a
// worker, an unbound TV and a not-yet-joined phone carry neither.
// A TV also carries `tvId` (its screen, from the `encore_tv` cookie) and `tvKey` (this socket, for the seat).
export type SocketData = {
	role: string;
	workerId?: string;
	singerId?: string;
	/** The cookie's token, re-checked at open: a Leave can land between the upgrade and the open. */
	sessionToken?: string;
	roomId?: string;
	tvId?: string;
	/** The TV page's storage id (`screen=`), which links a changed cookie to its old screen (tv-seat.ts). */
	tvScreen?: string;
	tvKey?: number;
	/** A `/tv`'s `?show=`, which seeds what a screen with no layout yet shows. */
	show?: TvShow | null;
	/** A `/tv`'s join address with no saved one (`fallbackJoinOrigin` at its upgrade). Its snapshot's QR opens
	 *  `liveJoinOrigin` of it, so a saved address outranks it from the moment it is saved (03 D-21, #1791, #2154). */
	joinOrigin?: string;
	/** A `/tv` page's first socket (`fresh=1`): a reload, so the screen tries every extra again (D-48). */
	fresh?: boolean;
	/** A `/tv` turned away at open (the room's screen cap): its close has nothing to undo. */
	refused?: boolean;
	/** #5274: a phone whose cookies hold the admin session at the upgrade (`adminSessionOf`, the door's check), never a
	 *  client claim. Its `me.isAdmin`. shortcut: read once per socket; a sign-out shows on the next connect. */
	isAdmin?: boolean;
	/** A `role=admin`'s tokens, checked at the upgrade and re-checked each window (D-45). */
	admin?: { key?: string; device?: string };
	/** A `/tv` shut out (T-15): one screen too many, or removed, and by whom. Its snapshot says so. */
	shutOut?: { status: 'removed' | 'too-many'; by?: PersonRef };
	/** Paces this socket's snapshots (`hello`, `resync`). */
	pacer?: SnapshotPacer;
	/** The room as this socket last had it: each broadcast is sent as the deltas from it. None before its snapshot. */
	view?: PhoneRoom;
	/** A TV's screen as it last had it: its broadcasts are the `tv.*` deltas from this (D-21). */
	tv?: TvSnapshot;
	/** D-37: this phone said in its `hello` that it shows the turn moment's Start; a TV, that it shows T-03. */
	showsStart?: boolean;
	/** D-37: the turn this socket was last told `turn.you-up` for, so each start is told to it once (#4628). */
	youUpFor?: string;
	/** This socket's outgoing deltas, at most one frame per window (API-06). */
	frames?: ReturnType<typeof createFrameCoalescer>;
};

export type Ws = ServerWebSocket<SocketData>;
