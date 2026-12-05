// G-26 §6-§7: the Sound sheet's two writes, `play.key` and `play.guide` on the song on stage (D-05: your own song is
// always yours). Each shows at once on this phone and rolls back on a refusal (AR-22); a landed key change says so for
// 2 s ("Key +1 on the TV now"). One op per tap; the TV applies the last.
import type { Now, RoomOp } from '$lib/contract';
import type { RunOptions } from '$lib/party/ops';
import { t } from '$lib/copy';

type Run = (op: RoomOp, o: RunOptions) => unknown;
type Toast = (message: string, durationMs: number) => void;

export const KEY_TOAST_MS = 2_000;

export function setKey(now: Now, keyShift: number, run: Run, toast: Toast): void {
	const before = now.keyShift;
	run(
		{ op: 'play.key', turnId: now.turnId, keyShift },
		{
			apply: () => ((now.keyShift = keyShift), () => (now.keyShift = before)),
			onSettled: (ok) => ok && toast(t.toast.keyOnTv(t.turn.key.value(keyShift)), KEY_TOAST_MS)
		}
	);
}

export function setGuide(now: Now, level: number, run: Run): void {
	const before = now.guideLevel;
	run(
		{ op: 'play.guide', turnId: now.turnId, level },
		{ apply: () => ((now.guideLevel = level), () => (now.guideLevel = before)) }
	);
}
