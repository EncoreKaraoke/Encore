// Capabilities — what the machine lets an actor do. A joined singer reads the party; the admin, holding an
// `encore_admin` session, runs the machine. See docs/SERVER.md#the-host-key. The room's own controls (playback, skip,
// the line, people, screens, settings, the night) are not here: they are canRoom() against the room's opt-in host and
// its locks (D-02, src/lib/server/rooms/room-gate.ts), and an admin session grants nothing there (API-07).

export type Capability =
	/** Send a player command at all: being IN the room. Which ones land is the room gate's (realtime/player.ts). */
	| 'player:control'
	/** Change this room's quality ceiling, a processing setting. */
	| 'settings:write-processing'
	/** Change deployment-wide separator and process policy, and the join address. */
	| 'settings:write-global'
	/** Read /api/metrics in full (its CSV and the details a guest's view withholds), a song's history on /metrics/*
	 *  and /api/audit/*, /api/admin/library/sizes, and /admin. */
	| 'operator:read'
	/** Delete a song from the library entirely, or undo that within its window. */
	| 'media:delete'
	/** Change a library song for every room, such as re-picking its lyrics, renaming it or keeping it. */
	| 'media:edit'
	/** Reset a kept person's phones: sign out every one and forget the person (docs/SERVER.md#kept-people). */
	| 'people:reset'
	/** See the room's screens on the Screens page. Acting on one is the `screens` room control. */
	| 'screens:manage'
	/** Read Ready for tonight, ask the machines to check again, and play its test sound on the TV. */
	| 'ready:check';

/** The Server side of the settings split (proposal 30 v2): processing, the library, accounts and the network.
 *  Everything else is the Party's, open to anyone joined. */
const HOST_ONLY: ReadonlySet<Capability> = new Set([
	'settings:write-processing',
	'settings:write-global',
	'operator:read',
	'media:delete',
	'media:edit',
	'people:reset'
]);

export interface Actor {
	/** Resolved from the session cookie at WS upgrade, or from the cookie on an HTTP request. */
	singerId?: string;
	/** True only when the request carries a live `encore_admin` session. Never set on a socket. */
	host?: boolean;
}

/** Whether `actor` may do `capability`. The host may do everything, joined or not, so an unjoined host phone can still
 *  open every page; anyone else needs to be joined, and never gets a host-only capability. */
export function can(actor: Actor | null | undefined, capability: Capability): boolean {
	if (actor?.host === true) return true;
	if (HOST_ONLY.has(capability)) return false;
	return Boolean(actor?.singerId);
}
