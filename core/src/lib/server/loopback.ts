// Who's on this machine, and whether fixtures are on. Its own module, so the routes that ask (join, surprise) don't pull
// the fixture door into a plain build.

export const fixturesOn = (): boolean => process.env.ENCORE_FIXTURES === '1';

/** A peer on this machine: 127.0.0.0/8 or ::1, IPv4-mapped in either spelling (`URL` writes `::ffff:7f00:1`). */
export function isLoopbackAddress(address: string): boolean {
	const a = address.toLowerCase();
	return (
		a === '::1' ||
		/^(::ffff:)?127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a) ||
		/^::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(a)
	);
}

/**
 * A join address no phone opens: loopback, `localhost`, the unspecified 0.0.0.0 or ::, or a single-label host (a
 * machine name a phone on the LAN cannot resolve). Anything UNPARSEABLE counts as reachable, because a false
 * "unreachable" hides a QR that works. D-13's "Phones can join" reads such an address as not ready (redesign T6).
 */
export function isUnreachableJoinOrigin(origin: string | null | undefined): boolean {
	if (!origin) return false;
	let host: string;
	try {
		host = new URL(origin).hostname;
	} catch {
		return false;
	}
	const h = host.replace(/^\[|\]$/g, '').toLowerCase();
	if (h === 'localhost' || h === '0.0.0.0' || h === '::' || isLoopbackAddress(h)) return true;
	// A dotted host or any other IPv6 literal is assumed routable.
	return !h.includes('.') && !h.includes(':');
}

/** A Host naming this machine: localhost, 127.0.0.0/8 or [::1]. */
export function isLoopbackHost(hostname: string): boolean {
	const h = hostname.toLowerCase();
	return h === 'localhost' || h === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}
