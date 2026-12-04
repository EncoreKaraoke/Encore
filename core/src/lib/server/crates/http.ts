// What every /api/room/crates handler shares (03 D-09, §1.3): a joined caller from the session; for a write,
// `canRoom('crates')`; and a 500 that names no detail.
// Edits are not capped: 03's usual 10 a minute would stop an editor sorting a crate item by item. Only creation is
// (`createRefusal` in service.ts).
import { isHttpError, type Cookies } from '@sveltejs/kit';
import { getApp, type EncoreApp } from '../app';
import { apiFail } from '../http/api';
import { joinedSingerId } from '../host-gate';
import { roomGate, roomGateRefusal } from '../rooms/room-gate';

interface Event {
	cookies: Pick<Cookies, 'get'>;
}

/** `canEdit`: may this caller change crates (a read uses it to pick which crates they see). */
export async function asJoined(
	event: Event,
	kind: 'read' | 'write',
	fn: (app: EncoreApp, singerId: string, canEdit: boolean) => Response | Promise<Response>
): Promise<Response> {
	try {
		const app = getApp();
		const singerId = joinedSingerId(event.cookies);
		if (!singerId) return apiFail(401, 'not_joined');
		const gate = roomGate(app, singerId, 'crates');
		if (kind === 'write' && !gate.ok) return roomGateRefusal(gate);
		const res = await fn(app, singerId, gate.ok);
		// D-42: every crate change bumps the room's `cratesRev`, so another phone on C-12/C-13 refetches (room.patch).
		if (kind === 'write' && res.ok) {
			app.cratesRev = (app.cratesRev ?? 0) + 1;
			app.roomChanged?.();
		}
		return res;
	} catch (err) {
		if (isHttpError(err)) throw err;
		console.error(`[core] crates: ${(err as Error).name}`);
		return apiFail(500, 'internal', true);
	}
}
