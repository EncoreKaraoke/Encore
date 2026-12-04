// D-34: your own `MeView` over HTTP, as the snapshot builds it, with the account fields only this request can tell:
// `kept` is this phone's device cookie naming your person, not merely having one (a person kept elsewhere reads false).
import type { Cookies } from '@sveltejs/kit';
import type { MeView } from '../../contract';
import type { EncoreApp } from '../app';
import { readDevice } from '../people/keep';
import { meViewOf } from '../realtime/room-snapshot';
import { inviteViews } from '../rooms/handover';
import { hostNow } from '../rooms/room-gate';
import type { StoredSinger } from './repository';

/** The socket's view of the account fields (D-34 `me.patch`): a linked session is the phone that kept it. */
export function accountOf(
	app: EncoreApp,
	singerId: string
): Pick<MeView, 'kept' | 'hasLogin' | 'personId' | 'username'> | undefined {
	const personId = app.singers.byId(singerId)?.personId;
	if (!personId) return undefined;
	const login = app.people.loginOf(personId);
	return { personId, kept: true, hasLogin: !!login, ...(login && { username: login.username }) };
}

export function meFor(
	app: EncoreApp,
	singer: StoredSinger,
	cookies: Pick<Cookies, 'get' | 'set'>,
	req: { request: Request; url: URL }
): MeView {
	const me = meViewOf(singer, hostNow(app), app.now(), inviteViews(app));
	const personId = singer.personId;
	if (!personId) return me;
	const login = app.people.loginOf(personId);
	return {
		...me,
		personId,
		kept: readDevice(app, cookies, req)?.person.id === personId,
		hasLogin: !!login,
		...(login && { username: login.username })
	};
}
