// Room capabilities: the ten room controls, the opt-in host and the one decision function (03 §1.5, D-02, D-40).

export const ROOM_CONTROLS = [
	'playback',
	'skip',
	// The key and guide of someone else's song on stage (#5674, DL-BLD-184).
	'sound',
	'line',
	'people',
	'screens',
	'settings',
	'crates',
	'phases',
	'night'
] as const;
export type RoomControl = (typeof ROOM_CONTROLS)[number];

export type PersonRef = { singerId: string; personId?: string };
export type Actor = PersonRef;

export interface HostInvite {
	id: string;
	to: PersonRef;
	expiresAt: string;
}
export interface MyHostInvite {
	id: string;
	from: PersonRef;
	expiresAt: string;
}

export interface HostState {
	by: PersonRef;
	since: string;
	/** The single locks, kept even while `all` is true. */
	locks: RoomControl[];
	/** Lock everything. */
	all: boolean;
	away?: { since: string; opensAt: string };
	/** Only ever sent to the host's own sockets. */
	invite?: HostInvite;
}

/** D-40: what Stop being host's Undo sends back (`POST /api/room/host { restore }`). */
export interface HostRestore {
	locks: RoomControl[];
	all: boolean;
	since: string;
}

export type HostAnswer = 'declined' | 'expired';
export type AskTarget = RoomControl | 'host';

/** The one room-control check for HTTP and WS alike. `nowMs` is passed in because the contract reads no clock. */
export function canRoom(
	actor: Actor,
	room: { host: HostState | null },
	control: RoomControl,
	nowMs: number
): 'yes' | 'locked' {
	const host = room.host;
	if (!host) return 'yes';
	if (host.by.singerId === actor.singerId) return 'yes';
	if (host.away && nowMs >= Date.parse(host.away.opensAt)) return 'yes';
	return host.all || host.locks.includes(control) ? 'locked' : 'yes';
}
