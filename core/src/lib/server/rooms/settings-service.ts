// D-43, D-44: a phone's change to the room's settings (#5460). Gated per control, checked, saved, and told to the room
// in ONE broadcast that carries every effect: a fresh Up for grabs pick and the sound check a new output resets ride
// it, rather than a sync and a checks push of their own. The route only parses, rate-limits and answers.
import {
	PHASE_KEYS,
	patchError,
	toRoomSettings,
	toStoredPatch,
	type RoomSettings,
	type RoomSettingsPatch
} from '../../contract/settings';
import type { RoomControl } from '../../contract/roles';
import { queueOverCap } from '../../contract/core/settings';
import type { ChecksDeps } from '../checks/deps';
import type { RoomsDeps } from './deps';
import type { HostResult } from './host-service';
import { roomGate } from './room-gate';

const isPhase = (k: string) => (PHASE_KEYS as readonly string[]).includes(k);

/** The controls a patch needs: `phases` for the phase times, `settings` for every other key (canRoom, D-02). */
function controlsOf(keys: readonly string[]): RoomControl[] {
	return [
		...(keys.some(isPhase) ? ['phases' as const] : []),
		...(keys.some((k) => !isPhase(k)) ? ['settings' as const] : [])
	];
}

/** An empty patch names no control and changes nothing, so it is refused rather than broadcast (#5036). */
export async function saveRoomSettings(
	// A new output rebuilds the checks, which read their own deps.
	app: RoomsDeps & ChecksDeps,
	singerId: string,
	patch: Record<string, unknown>
): Promise<HostResult<RoomSettings>> {
	const keys = Object.keys(patch);
	if (keys.length === 0) return { ok: false, status: 400, code: 'bad_request' };
	for (const control of controlsOf(keys)) {
		const gate = roomGate(app, singerId, control);
		if (!gate.ok)
			return gate.code === 'locked'
				? { ok: false, status: 403, code: 'locked', detail: { host: gate.host.by.singerId } }
				: { ok: false, status: 401, code: 'not_joined' };
	}
	const roomId = app.activeRoomId;
	const current = app.settings.getRoom(roomId);
	const field = patchError(patch, current);
	if (field) return { ok: false, status: 400, code: 'bad_request', detail: { field } };
	// NG-071 (5): Songs in queue never goes over the box's Processing at once, No limit included.
	const cap = app.settings.getGlobal().maxProcessesPerSinger;
	if ('songsPerGuest' in patch && queueOverCap(cap, patch.songsPerGuest as number | null))
		return { ok: false, status: 409, code: 'below_queue_limit', detail: { cap: String(cap) } };

	app.settings.setRoom(toStoredPatch(patch as RoomSettingsPatch), roomId);
	// The switch picks the lobby's songs afresh, so it gains or loses them in this broadcast.
	if ('upForGrabs' in patch) app.upForGrabs?.(true);
	// A new output means the room tests the sound again (D-43, D-13).
	if ('audioOutput' in patch && patch.audioOutput !== current.audioOutput) {
		app.checks.soundUntested();
		await app.checks.rebuild(app);
	}
	const settings = app.settings.getEffective(roomId);
	// The one broadcast: `settings:changed`, and the D-01 `room.patch` its rebuild sends.
	app.publish({ type: 'settings:changed', settings });
	return { ok: true, data: toRoomSettings(settings.room, settings.global.maxProcessesPerSinger) };
}
