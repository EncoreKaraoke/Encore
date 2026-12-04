// Capabilities — the ONE place that answers "is this actor allowed to do that?". A joined singer runs the party;
// the host, holding an `encore_admin` session, runs the machine. See docs/SERVER.md#the-host-key.

export type Capability =
	/** Pause, resume, skip, restart, seek the current song. Not its key or guide: those are its singer's alone, an
	 *  ownership rule like On deck's rather than a capability (realtime/player.ts). */
	| 'player:control'
	/** Remove someone else's queue entry. */
	| 'queue:remove-any'
	/** Reorder someone else's queue entry. */
	| 'queue:reorder-any'
	/** Change this room's Party settings: turns, sound, the TV and lyrics. */
	| 'settings:write-room'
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
	/** See and name the room's screens, and choose what each shows, on the Screens page. */
	| 'screens:manage'
	/** Remove a screen from the room, or make one the TV: the TV holds the seat, and its holder can end songs. */
	| 'screens:remove'
	/** Play the room's night on the TV ("Show the night"). */
	| 'night:show'
	/** Read Ready for tonight, ask the machines to check again, and play its test sound on the TV. */
	| 'ready:check'
	/** Remove someone who is away from the room, on the People page (proposal 50). */
	| 'people:remove-away'
	/** Remove anyone from the room, someone here included. */
	| 'people:remove-any';

/** The Server side of the settings split (proposal 30 v2): processing, the library, accounts and the network.
 *  Everything else is the Party's, open to anyone joined. */
const HOST_ONLY: ReadonlySet<Capability> = new Set([
	'settings:write-processing',
	'settings:write-global',
	'operator:read',
	'media:delete',
	'media:edit',
	'people:reset',
	'people:remove-any',
	'screens:remove'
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
