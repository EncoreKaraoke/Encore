// Who's on this machine, and whether fixtures are on. Its own module, so the routes that ask (join, surprise) don't pull
// the fixture door into a plain build.

export const fixturesOn = (): boolean => process.env.ENCORE_FIXTURES === '1';

// vite.config.ts `define`: true only in a dev or ENCORE_FIXTURES=1 build. Under unit tests (no Vite) it is a global a
// test may set, and off otherwise.
declare const __ENCORE_FIXTURES__: boolean | undefined;

/** A fixture BUILD. The local doors need it as well as their runtime checks, so a release build has none, even with a
 *  proxy on the same box making every phone look like loopback (#3934 review). */
export const fixturesBuilt = (): boolean => typeof __ENCORE_FIXTURES__ !== 'undefined' && !!__ENCORE_FIXTURES__;

/** The fixture door's caller: a fixture build with fixtures on, asked from this machine by this machine's name. The
 *  Host check stops DNS rebinding: a page on another name that resolves to 127.0.0.1 sends its own Host. */
export function localFixtureCaller(event: { getClientAddress(): string; url: URL }): boolean {
	return (
		fixturesBuilt() && fixturesOn() && isLoopbackAddress(event.getClientAddress()) && isLoopbackHost(event.url.hostname)
	);
}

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

/** #5273: a request from another machine, at an address phones can open. Both halves: under Docker the box's own
 *  browser arrives from the bridge's gateway, but at a loopback Host. */
export function fromAnotherMachine(clientAddress: string, origin: string): boolean {
	return !isLoopbackAddress(clientAddress) && !isUnreachableJoinOrigin(origin);
}

/** A Host naming this machine: localhost, 127.0.0.0/8 or [::1]. */
export function isLoopbackHost(hostname: string): boolean {
	const h = hostname.toLowerCase();
	return h === 'localhost' || h === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}
