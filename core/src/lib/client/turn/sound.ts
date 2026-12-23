// G-26 §6-§7: the Sound sheet's two writes, `play.key` and `play.guide` on the song on stage (D-05: your own song is
// always yours). Each shows at once on this phone and rolls back on a refusal (AR-22); a landed key change says so for
// 2 s ("Key +1 on the TV now"). One op per tap; the TV applies the last.
import type { Now, RoomOp } from '$lib/contract';
import type { RunOptions } from '$lib/party/ops';
import { t } from '$lib/copy';
import { guideName } from './turnState';

type Run = (op: RoomOp, o: RunOptions) => unknown;
type Toast = (message: string, durationMs: number) => void;

export const KEY_TOAST_MS = 2_000;

/** `made` (#5645): the TV plays the key once the box has made it, so the landing is told by `keyLanding`, not here,
 *  and `now.keyShift` changes only when the server says so: a refused key is never applied, so it never toasts. The
 *  caller shows the tapped key until `settled`. */
export function setKey(now: Now, keyShift: number, run: Run, toast: Toast, made = false, settled?: () => void): void {
	const before = now.keyShift;
	run(
		{ op: 'play.key', turnId: now.turnId, keyShift },
		made
			? { onSettled: () => settled?.() }
			: {
					apply: () => ((now.keyShift = keyShift), () => (now.keyShift = before)),
					onSettled: (ok) => ok && toast(t.toast.keyOnTv(t.turn.key.value(keyShift)), KEY_TOAST_MS)
				}
	);
}

/** #5645: what a key change on a TV that plays made keys says, from the key set and the key heard before and now:
 *  "Key +2 on the TV now" when the room starts hearing the key set, "Key +2 in about 10 s" when a new key waits to be
 *  made, else nothing (a key it can't make shows on the sheet). */
export function keyLanding(
	was: { key: number; heard: number },
	is: { key: number; heard: number; unmade: boolean }
): string | null {
	const value = t.turn.key.value(is.key);
	if (is.heard === is.key && (is.heard !== was.heard || is.key !== was.key)) return t.toast.keyOnTv(value);
	if (is.key !== was.key && !is.unmade) return t.toast.keySoon(value);
	return null;
}

/** #5645: how long a run of Key taps must hold still on a TV that plays made keys before one key is sent. */
export const KEY_TAP_SETTLE_MS = 600;

/** One `send` per run of taps, `ms` after the last: each step sent would toast, and a step through a key already made
 *  (0, say) would swap the TV to it on the way. */
export function settledKey(send: () => void, ms = KEY_TAP_SETTLE_MS): { tap(): void; stop(): void } {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const stop = () => clearTimeout(timer);
	return {
		tap() {
			stop();
			timer = setTimeout(send, ms);
		},
		stop
	};
}

export function setGuide(now: Now, level: number, run: Run, o: RunOptions = {}): void {
	const before = now.guideLevel;
	run(
		{ op: 'play.guide', turnId: now.turnId, level },
		{ apply: () => ((now.guideLevel = level), () => (now.guideLevel = before)), ...o }
	);
}

/** #5674 (DL-BLD-184): how long "Key −1 for Theo" stays up with its Undo. */
export const SOUND_UNDO_MS = 5_000;

/** One person's run of changes to one turn's key or guide from Now. Its Undo goes back to `before`, the value ahead of
 *  the run; another change on the same turn while the run's toast is up extends it. */
export interface SoundRun {
	turnId: string;
	before: number;
	until: number;
}

export function extendRun(run: SoundRun | null, turnId: string, before: number, at: number): SoundRun {
	const same = !!run && run.turnId === turnId && at < run.until;
	return { turnId, before: same ? run.before : before, until: at + SOUND_UNDO_MS };
}

/** The guide level a toast says, lower-case: off, low or full. */
export const guideWord = (level: number | null): string => t.turn.guide[guideName(level)].toLowerCase();
