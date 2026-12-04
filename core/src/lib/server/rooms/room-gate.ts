// D-02: the one room-control check on the server, for HTTP and WS alike. It answers through the contract's
// `canRoom()` against the room's stored host. An admin session grants nothing here (API-07). Relative imports
// only: server.ts reaches this.

import { canRoom, type HostState, type RoomControl } from '../../contract/roles';
import type { ApiError } from '../../contract';
import type { RoomRepository } from './repository';

export type RoomGate =
	{ ok: true } | { ok: false; code: 'not_joined' } | { ok: false; code: 'locked'; host: HostState };

export interface RoomGateDeps {
	rooms: Pick<RoomRepository, 'host'>;
	activeRoomId: string;
	now: () => number;
}

/** May this singer use `control` in the served room? Not joined is never yes; otherwise the host's locks decide. */
export function roomGate(app: RoomGateDeps, singerId: string | undefined, control: RoomControl): RoomGate {
	if (!singerId) return { ok: false, code: 'not_joined' };
	const host = app.rooms.host(app.activeRoomId);
	if (canRoom({ singerId }, { host }, control, app.now()) === 'yes') return { ok: true };
	return { ok: false, code: 'locked', host: host! };
}

/** The HTTP refusal: `401 not_joined`, or `403 locked` naming the host (03 §1.3). */
export function roomGateRefusal(gate: Exclude<RoomGate, { ok: true }>): Response {
	const body: ApiError =
		gate.code === 'locked'
			? { ok: false, code: 'locked', retryable: false, detail: { host: gate.host.by.singerId } }
			: { ok: false, code: 'not_joined', retryable: false };
	return Response.json(body, { status: gate.code === 'locked' ? 403 : 401 });
}
