// Who is asking on the People routes, from the cookies alone: the joined singer and their room, or the host in the
// active room. Null for anyone else.
import type { Cookies } from '@sveltejs/kit';
import type { EncoreApp } from '../app';
import type { Actor } from '../capabilities';
import { isHost } from '../host-gate';
import { SESSION_COOKIE } from './repository';

export function peopleActor(app: EncoreApp, cookies: Pick<Cookies, 'get'>): { actor: Actor; roomId: string } | null {
	const me = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
	const host = isHost(cookies);
	if (!me && !host) return null;
	return { actor: { singerId: me?.id, host }, roomId: me?.roomId ?? app.activeRoomId };
}
