// C-24's one sheet, shared by every locked control (Skip, the line, End the night, Edit crate) and by a refused op:
// a control opens it, the (client) layout's PartyLocked shows it. An event sheet, so no history entry (AR-34).
import type { RoomControl } from '$lib/contract';

// `told`: whoever opened it said the control is locked (a locked tap, or a refusal whose `me.patch` may still be on its
// way, #4942). The sheet shows it locked until live capabilities say so too, then follows them.
export const lockedSheet = $state<{ control: RoomControl | null; told: boolean }>({ control: null, told: false });

export function openLocked(control: RoomControl): void {
	lockedSheet.control = control;
	lockedSheet.told = true;
}

/** C-24 §7: one 15 s clock for a quiet host's minutes, so the page plate and the sheet never disagree. */
export const LOCK_TICK_MS = 15_000;
export const lockClock = $state({ now: 0 });
let holders = 0;
let timer: ReturnType<typeof setInterval> | undefined;

/** From an `$effect` while a countdown shows: re-reads `read` (core's clock) now and every tick until released. */
export function holdLockClock(read: () => number): () => void {
	lockClock.now = read();
	if (holders++ === 0) timer = setInterval(() => (lockClock.now = read()), LOCK_TICK_MS);
	return () => {
		if (--holders === 0) clearInterval(timer);
	};
}
