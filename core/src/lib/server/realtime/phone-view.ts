// The room as a phone is sent it (#5460): what a phone may not see is taken out here, not in the socket handler.
import type { Delta, PhoneRoom, RoomSnapshot } from '../../contract/state';
import { phoneCheers } from './room-diff';

/** A phone's room: its cheers name no one (#4308). The admin's own phone reads `me.isAdmin` (#5274). A phone the
 *  night's end is held from (fixture builds only, #5184) reads the night as going on. A socket not in the room is not
 *  told its join code (ENC-NGW-009): the Room view's code and link are for the room's own phones. */
export function phoneRoomOf(
	room: RoomSnapshot,
	o: { isAdmin?: boolean; endHeld: boolean; joined: boolean }
): PhoneRoom {
	const me = o.isAdmin ? { ...room.me, isAdmin: true } : room.me;
	const seen = o.joined ? room.room : { ...room.room, code: '' };
	const phone = { ...room, room: seen, me, cheers: phoneCheers(room.cheers) };
	return o.endHeld && phone.room.ended ? { ...phone, room: { ...phone.room, ended: null } } : phone;
}

/** The logged deltas without the night's end, for a phone it is held from. */
export const withoutEnd = (d: readonly Delta[]): Delta[] =>
	d.flatMap((x): Delta[] => {
		if (x.type === 'room.ended') return [];
		if (x.type !== 'room.patch' || !('ended' in x.patch)) return [x];
		const { ended: _held, ...patch } = x.patch;
		return Object.keys(patch).length ? [{ ...x, patch }] : [];
	});
