// #2320: a TV socket stands for nobody. A /tv in a browser that also joined as a guest holds that guest's session
// cookie, but the upgrade gives the socket no singer, so the room's presence step (room.present) counts no one here.
import { test, expect } from 'bun:test';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { socketSingerId } from '$lib/server/ws/socket-data';

/** What room.present and room.close do with a socket's singer. */
const open = (p: PresenceTracker, singerId: string | undefined) => void (singerId && p.connect(singerId, 0));

test('a TV socket holding a guest cookie does not count that guest as here', () => {
	const presence = new PresenceTracker();
	open(presence, socketSingerId('tv', 's-maya'));
	expect(presence.online()).toEqual([]);
	expect(presence.sockets('s-maya')).toBe(0);
});

test('a phone socket with the same cookie does', () => {
	const presence = new PresenceTracker();
	open(presence, socketSingerId('phone', 's-maya'));
	expect(presence.online()).toEqual(['s-maya']);
	expect(socketSingerId('phone', undefined)).toBeUndefined();
});
