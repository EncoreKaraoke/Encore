// Who's on this machine, and whether fixtures are on. Its own module, so the routes that ask (join, surprise) don't pull
// the fixture door into a plain build.

export const fixturesOn = (): boolean => process.env.ENCORE_FIXTURES === '1';

/** A peer on this machine: 127.0.0.0/8 or ::1, in either IPv6 spelling. */
export function isLoopbackAddress(address: string): boolean {
	const a = address.toLowerCase();
	return a === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a) || /^::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a);
}

/** A Host naming this machine: localhost, 127.0.0.0/8 or [::1]. */
export function isLoopbackHost(hostname: string): boolean {
	const h = hostname.toLowerCase();
	return h === 'localhost' || h === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}
