// NG-073: Songs in queue (the phone's C-02) and Processing at once (the admin's A-16) step 1 to 20, then No limit,
// on one stepper each. One step past the ceiling stands for No limit (null for the queue, 0 for the box). Shared by
// both surfaces, so it lives outside client/ and admin/. Pure, so unit-tested.
import { PROCESSES_UNCAPPED, SONGS_PER_GUEST_CEILING } from '$lib/contract';

/** The stepper's value for No limit. Both ceilings are 20. */
export const NO_LIMIT_STEP = SONGS_PER_GUEST_CEILING + 1;

/** Songs in queue's stepper: up to the box's Processing at once, and No limit only while that is No limit too. */
export function queueSteps(songsPerGuest: number | null, processCap: number) {
	const max = processCap === PROCESSES_UNCAPPED ? NO_LIMIT_STEP : Math.min(processCap, SONGS_PER_GUEST_CEILING);
	return { value: songsPerGuest ?? NO_LIMIT_STEP, min: 1, max };
}
export const queueFromStep = (v: number): number | null => (v >= NO_LIMIT_STEP ? null : v);

/** Processing at once's stepper: down to the room's Songs in queue (`floor`), then 20, then No limit. While the
 *  room's Songs in queue is No limit (`floor` null), No limit is the only value. */
export function boxSteps(perSinger: number, floor: number | null) {
	const value = perSinger === PROCESSES_UNCAPPED ? NO_LIMIT_STEP : perSinger;
	return { value, min: floor === null ? NO_LIMIT_STEP : Math.max(1, floor), max: NO_LIMIT_STEP };
}
export const boxFromStep = (v: number): number => (v >= NO_LIMIT_STEP ? PROCESSES_UNCAPPED : v);
