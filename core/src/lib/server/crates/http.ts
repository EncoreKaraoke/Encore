// What every /api/room/crates handler shares (03 D-09, §1.3): a joined caller from the session; for a write,
// `canRoom('crates')`; and a 500 that names no detail (withCaller, #3839).
// Edits are not capped: 03's usual 10 a minute would stop an editor sorting a crate item by item. Only creation is
// (`createRefusal` in service.ts).
import type { EncoreApp } from '../app';
import { joinedSingerId } from '../host-gate';
import { withCaller, type CallerEvent } from '../http/with-caller';
import { roomGate, roomGateRefusal } from '../rooms/room-gate';

/** `canEdit`: may this caller change crates (a read uses it to pick which crates they see). */
export function asJoined(
	event: CallerEvent,
	kind: 'read' | 'write',
	fn: (app: EncoreApp, singerId: string, canEdit: boolean) => Response | Promise<Response>
): Promise<Response> {
	const who = (_: EncoreApp, e: CallerEvent) => joinedSingerId(e.cookies) ?? null;
	return withCaller(event, { tag: 'crates', who }, async (app, singerId) => {
		const gate = roomGate(app, singerId, 'crates');
		if (kind === 'write' && !gate.ok) return roomGateRefusal(gate);
		const res = await fn(app, singerId, gate.ok);
		// D-42: every crate change bumps the room's `cratesRev`, so another phone on C-12/C-13 refetches (room.patch).
		if (kind === 'write' && res.ok) {
			app.cratesRev = (app.cratesRev ?? 0) + 1;
			app.roomChanged?.();
		}
		return res;
	});
}
