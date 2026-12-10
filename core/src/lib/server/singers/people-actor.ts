// Who is asking on the People routes, from the cookies alone: the singer joined in the active room, or the host. Null
// for anyone else, a session from another room included.
import type { Cookies } from '@sveltejs/kit';
import type { EncoreApp } from '../app';
import type { Actor } from '../capabilities';
import { isHost, joinedSingerId } from '../host-gate';

export function peopleActor(app: EncoreApp, cookies: Pick<Cookies, 'get'>): { actor: Actor; roomId: string } | null {
	const singerId = joinedSingerId(cookies);
	const host = isHost(cookies);
	if (!singerId && !host) return null;
	return { actor: { singerId, host }, roomId: app.activeRoomId };
}
