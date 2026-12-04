// Who is the admin, from the two cookies that can say so: the admin key's session, or a phone kept by a login with the
// admin flag (docs/SERVER.md#the-host-key). HTTP only (host-gate.ts): no room control asks (D-02, API-07).
import type { HostKey } from './host-key';
import type { PeopleRepository } from './people/repository';

type Deps = { hostKey: HostKey; people: PeopleRepository; now: () => number };

export function hostByTokens(app: Deps, hostToken: string | undefined | null, deviceToken: string | undefined | null) {
	if (app.hostKey.isHost(hostToken, app.now())) return true;
	if (!deviceToken) return false;
	const device = app.people.byDevice(deviceToken, app.now());
	return device ? app.people.loginOf(device.person.id)?.admin === true : false;
}
