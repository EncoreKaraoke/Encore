// What a /ws socket carries, for every role's module (docs/SERVER.md#the-socket-protocol). Relative imports only:
// server.ts loads this, and `$lib` does not resolve in the runtime image.

import type { ServerWebSocket } from 'bun';
import type { ServerEvent, TvShow } from '../../contract';
import type { RoomSnapshot } from '../../contract/state';
import type { createFrameCoalescer } from '../realtime/frame-coalescer';
import type { SnapshotPacer } from '../realtime/ring';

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
	/** The socket's `encore_admin` cookie, checked against the live host sessions at a `/tv`'s `tv:claim` and at a phone's
	 *  `for-room` op and `seek` (HubDeps.actorIsHost), and nowhere else. */
	hostToken?: string;
	/** The socket's device cookie, read with `hostToken` at the same frames, for a login with the admin flag. */
	deviceToken?: string;
	/** A `/tv`'s `?show=`, which seeds what a screen with no layout yet shows. */
	show?: TvShow | null;
	/** A `/tv`'s join address (`joinOrigin` at its upgrade): what its snapshot's QR opens (03 D-21, #1791). */
	joinOrigin?: string;
	/** A `/tv` turned away at open (the room's screen cap), or a `role=admin`: its close has nothing to undo. */
	refused?: boolean;
	/** Paces this socket's snapshots (`hello`, `resync`). */
	pacer?: SnapshotPacer;
	/** The room as this socket last had it: each broadcast is sent as the deltas from it. None before its snapshot. */
	view?: RoomSnapshot;
	/** This socket's outgoing deltas, at most one frame per window (API-06); today's events ride along. */
	frames?: ReturnType<typeof createFrameCoalescer<ServerEvent>>;
};

export type Ws = ServerWebSocket<SocketData>;
