// D-19 join codes: rotation and idle expiry. Rotation changes only the code, so every session and socket in the room
// stays; a join with the old code is told it expired, never what the new one is. See docs/SERVER.md#join-codes.
import type { EncoreApp } from '../app';
import { CODE_IDLE_MS, type Room } from './repository';

/** A sweep pushes the idle deadline on at most once an hour, so a busy room does not write every 20 s. */
const KEEP_ALIVE_SLACK_MS = 3_600_000;

/** A new code for the room: admin's "Make a new room code", End the night after its Undo (D-23), and idle expiry. */
export function rotateRoomCode(app: Pick<EncoreApp, 'rooms' | 'now' | 'publish'>, roomId: string): Room | null {
	const room = app.rooms.rotateCode(roomId, app.now());
	// shim: legacy-adapter. The old TV renders its QR server-side, so it reloads its page data on this.
	if (room) app.publish({ type: 'room:code' });
	return room;
}

/** The membership sweep's half of OD-15: someone in the room keeps the code; 12 h with nobody expires it. */
export function sweepRoomCode(
	app: Pick<EncoreApp, 'rooms' | 'now' | 'publish'>,
	roomId: string,
	anyoneHere: boolean
): void {
	const now = app.now();
	const { codeExpiresAt } = app.rooms.codeState(roomId);
	if (anyoneHere) {
		if (codeExpiresAt === null || codeExpiresAt - now < CODE_IDLE_MS - KEEP_ALIVE_SLACK_MS)
			app.rooms.keepCodeAlive(roomId, now);
	} else if (codeExpiresAt !== null && codeExpiresAt <= now) {
		rotateRoomCode(app, roomId);
	}
}
