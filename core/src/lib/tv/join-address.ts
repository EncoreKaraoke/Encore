// THE JOIN ADDRESS AS A PERSON READS IT OFF A WALL — the one speller for every surface that prints it.

/** The host's notice for an address no phone can open (`isUnreachableJoinOrigin`), on /settings/server under the
 *  field that fixes it. Never on the TV: it is for the host, not the room (redesign T6). */
export const UNREACHABLE_JOIN = "Phones can't open this address";

/**
 * `http://192.168.1.20:3500/join/9DJECR` -> `192.168.1.20:3500`: the code is printed on its own, and the bare address
 * opens `/join` (D-33). A REAL path is PRESERVED, because a deployment under a sub-path has to show it, so only the join
 * path and a slash with nothing behind it are trimmed: a bare trailing slash at 44px on a ten-foot screen reads as a
 * path that got cut off.
 */
export function joinAddressLabel(joinUrl: string): string {
	return joinUrl
		.replace(/^https?:\/\//, '')
		.replace(/[?#].*$/, '')
		.replace(/\/join(\/[^/]*)?$/, '')
		.replace(/\/$/, '');
}
