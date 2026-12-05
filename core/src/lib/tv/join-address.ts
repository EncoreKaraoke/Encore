// THE JOIN ADDRESS AS A PERSON READS IT OFF A WALL — the one speller for every surface that prints it.

/** The host's notice for an address no phone can open (`isUnreachableJoinOrigin`), on /settings/server under the
 *  field that fixes it. Never on the TV: it is for the host, not the room (redesign T6). */
export const UNREACHABLE_JOIN = "Phones can't open this address";

/**
 * Unreachable: 127.0.0.0/8, `localhost`, `::1`, and any single-label host (a machine name a phone on the LAN cannot
 * resolve). Anything UNPARSEABLE is treated as REACHABLE, because a false "unreachable" hides a QR that works, which is
 * the worse error.
 */
export function isUnreachableJoinOrigin(origin: string | null | undefined): boolean {
	if (!origin) return false; // no address yet → nothing to warn about
	let host: string;
	try {
		host = new URL(origin).hostname;
	} catch {
		return false; // unparseable → do not claim it is unreachable
	}
	// URL leaves IPv6 hosts bracketed; strip for comparison.
	const h = host.replace(/^\[|\]$/g, '').toLowerCase();
	if (h === 'localhost') return true;
	if (h === '::1') return true;
	// IPv4 loopback block 127.0.0.0/8
	if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
	// A dotted host or any IPv6 literal (contains ':') is assumed routable; a single label with no dot is a bare machine
	// name a phone on the LAN cannot resolve.
	if (!h.includes('.') && !h.includes(':')) return true;
	return false;
}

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
