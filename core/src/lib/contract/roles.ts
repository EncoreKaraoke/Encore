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

/** #6222: the controls the host may let one person use through a lock ("Sam can" on C-11). Nothing else is grantable. */
export const GRANTABLE_CONTROLS = ['skip', 'sound'] as const satisfies readonly RoomControl[];
export type GrantableControl = (typeof GRANTABLE_CONTROLS)[number];
export const isGrantable = (c: unknown): c is GrantableControl => GRANTABLE_CONTROLS.includes(c as GrantableControl);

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
	/** #6222: who the host lets through a lock, by singer id; absent when nobody. The host's sockets carry everyone's,
	 *  anyone else's only their own. They end with this host. */
	grants?: Record<string, GrantableControl[]>;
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
	if (!host.all && !host.locks.includes(control)) return 'yes';
	// #6222: a grant opens only a grantable control, and only for the person it names.
	return isGrantable(control) && host.grants?.[actor.singerId]?.includes(control) ? 'yes' : 'locked';
}
