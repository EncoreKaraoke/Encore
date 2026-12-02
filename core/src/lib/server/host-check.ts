// Who is the host, from the two cookies that can say so: the admin key's session, or a phone kept by a login with the
// admin flag (docs/SERVER.md#the-host-key). One check for HTTP (host-gate.ts) and the socket (app.ts, server.ts).
import type { HostKey } from './host-key';
import { DEVICE_COOKIE, DEVICE_COOKIE_SECURE, type PeopleRepository } from './people/repository';

type Deps = { hostKey: HostKey; people: PeopleRepository; now: () => number };

export function hostByTokens(app: Deps, hostToken: string | undefined | null, deviceToken: string | undefined | null) {
	if (app.hostKey.isHost(hostToken, app.now())) return true;
	if (!deviceToken) return false;
	const device = app.people.byDevice(deviceToken, app.now());
	return device ? app.people.loginOf(device.person.id)?.admin === true : false;
}

/** The device cookie from a raw `Cookie` header, the `__Host-` one first, as the socket reads it at upgrade. */
export function readDeviceToken(cookieHeader: string | null): string | undefined {
	if (!cookieHeader) return undefined;
	const jar = new Map(
		cookieHeader.split(';').map((part) => {
			const at = part.indexOf('=');
			return [part.slice(0, at).trim(), part.slice(at + 1).trim()] as const;
		})
	);
	return jar.get(DEVICE_COOKIE_SECURE) || jar.get(DEVICE_COOKIE) || undefined;
}
