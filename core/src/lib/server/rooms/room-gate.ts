// D-02: the one room-control check on the server, for HTTP and WS alike. It answers through the contract's
// `canRoom()` against the room's host as it stands now: the stored host, and whether their phone is away (D-20).
// An admin session grants nothing here (API-07). Relative imports only: server.ts reaches this.

import { canRoom, type HostState, type RoomControl } from '../../contract/roles';
import { graceMsOf, type ApiError } from '../../contract';
import { AWAY_AFTER_MS, type PresenceTracker } from '../realtime/presence';
import { perApp } from '../per-app';
import type { SettingsRepository } from '../state/settings-repository';
import type { RoomRepository } from './repository';

export type RoomGate =
	{ ok: true } | { ok: false; code: 'not_joined' } | { ok: false; code: 'locked'; host: HostState };

export interface RoomGateDeps {
	rooms: Pick<RoomRepository, 'host'>;
	activeRoomId: string;
	now: () => number;
	/** Absent in a harness with no sockets: the host is then never away. */
	presence?: Pick<PresenceTracker, 'awaySinceOf' | 'sockets'>;
	settings?: Pick<SettingsRepository, 'getRoom'>;
}

// When the host's phone went away, kept past the presence record: a host whose record went `gone` is still host
// (DL-OWN-06), and still away. Keyed by singer, per app.
const awayMemo = perApp('room-gate.awayMemo', () => new Map<string, number>());

/** When the host's phone went away (D-20), or undefined while it is here. Away is D-20's: no socket, or a quiet one,
 *  for `AWAY_AFTER_MS`. A host with no presence record and nothing remembered never connected, and counts as here. */
function hostAwaySince(app: RoomGateDeps, singerId: string, now: number): number | undefined {
	if (!app.presence) return undefined;
	const memo = awayMemo(app);
	const since = app.presence.awaySinceOf(singerId, now);
	if (since !== undefined) {
		memo.set(singerId, since);
		return now - since >= AWAY_AFTER_MS ? since : undefined;
	}
	if (app.presence.sockets(singerId) > 0) {
		memo.delete(singerId);
		return undefined;
	}
	return memo.get(singerId);
}

/** The room's host as it stands now: the stored host with `away` when their phone is away, so `canRoom()` opens the
 *  locks at `opensAt` (since + the room's presence grace) and they come back with the phone. */
export function hostNow(app: RoomGateDeps, roomId = app.activeRoomId): HostState | null {
	const host = app.rooms.host(roomId);
	if (!host) return null;
	const now = app.now();
	const since = hostAwaySince(app, host.by.singerId, now);
	if (since === undefined) return host;
	const graceMs = graceMsOf(app.settings?.getRoom(roomId).presenceGraceMinutes ?? 0);
	return {
		...host,
		away: { since: new Date(since).toISOString(), opensAt: new Date(since + graceMs).toISOString() }
	};
}

/** Does a tap on a `/tv` take the seat and name the room's TV (DL-BLD-65)? The seat ends songs, so only when
 *  `screens` and `skip` are open (D-02) and anyone may skip; otherwise the tab stays a copy, with no sound, that can
 *  end nothing. A screen is no singer, so it is never the host. */
export function tapNamesTv(host: HostState | null, now: number, whoCanSkip: 'everyone' | 'singer'): boolean {
	const open = (control: RoomControl) => canRoom({ singerId: '' }, { host }, control, now) === 'yes';
	return whoCanSkip === 'everyone' && open('screens') && open('skip');
}

/** The quiet host's locks have lifted: away, and past `opensAt`. */
export function hostLocksOpen(host: HostState | null, now: number): boolean {
	return !!host?.away && now >= Date.parse(host.away.opensAt);
}

/** May this singer use `control` in the served room? Not joined is never yes; otherwise the host's locks decide. */
export function roomGate(app: RoomGateDeps, singerId: string | undefined, control: RoomControl): RoomGate {
	if (!singerId) return { ok: false, code: 'not_joined' };
	const host = hostNow(app);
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
