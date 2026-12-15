// D-34: your own `MeView` over HTTP, as the snapshot builds it, with the account fields only this request can tell:
// `kept` is this phone's device cookie naming your person, not merely having one (a person kept elsewhere reads false).
import type { MeView } from '../../contract';
import type { RoomsDeps } from '../rooms/deps';
import type { SingersDeps } from './deps';
import type { Caller } from '../http/caller';
import { meViewOf } from '../realtime/room-snapshot';
import { inviteViews } from '../rooms/handover';
import { hostNow } from '../rooms/room-gate';
import type { StoredSinger } from './repository';

/** The socket's view of the account fields (D-34 `me.patch`): a linked session is the phone that kept it. */
export function accountOf(
	app: SingersDeps,
	singerId: string,
	personId: string | null | undefined = app.singers.byId(singerId)?.personId
): Pick<MeView, 'kept' | 'hasLogin' | 'personId' | 'username'> | undefined {
	if (!personId) return undefined;
	const login = app.people.loginOf(personId);
	return { personId, kept: true, hasLogin: !!login, ...(login && { username: login.username }) };
}

/** `accountOf` for one broadcast: every socket's singer (`ids`) is read in one query at the first ask, not one query
 *  per socket. A singer outside `ids` is read alone. */
export function accountsOf(app: SingersDeps, ids: () => string[]): (singerId: string) => ReturnType<typeof accountOf> {
	let links: Map<string, string | null> | null = null;
	return (singerId) => {
		links ??= app.singers.personIds(ids());
		return accountOf(app, singerId, links.has(singerId) ? links.get(singerId) : undefined);
	};
}

export function meFor(app: SingersDeps & RoomsDeps, singer: StoredSinger, caller: Caller): MeView {
	// #5274: the admin's own phone, from its admin session cookies (the admin door's check), never a client claim.
	const me = { ...meViewOf(singer, hostNow(app), app.now(), inviteViews(app)), isAdmin: caller.isAdmin };
	const personId = singer.personId;
	if (!personId) return me;
	const login = app.people.loginOf(personId);
	return {
		...me,
		personId,
		kept: caller.device?.person.id === personId,
		hasLogin: !!login,
		...(login && { username: login.username })
	};
}
