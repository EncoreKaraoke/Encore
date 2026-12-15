// Who is asking on the People routes, from the request's caller alone: the singer joined in the active room, or the
// host. Null for anyone else, a session from another room included.
import type { EncoreApp } from '../app';
import type { Actor } from '../capabilities';
import type { Caller } from '../http/caller';

export function peopleActor(
	app: Pick<EncoreApp, 'activeRoomId'>,
	caller: Pick<Caller, 'singer' | 'isAdmin'>
): { actor: Actor; roomId: string } | null {
	const singerId = caller.singer?.id;
	const host = caller.isAdmin;
	if (!singerId && !host) return null;
	return { actor: { singerId, host }, roomId: app.activeRoomId };
}
