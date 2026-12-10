// G-25 §7: which turn failed, and the ready song of yours to sing instead. Pure, so it is unit-tested. The failed
// song is `cant` for the rest of the night (D-11), so it is never offered.
import type { Turn } from '$lib/contract/state';
import type { ErrorCode, RoomOp } from '$lib/contract';
import type { RunOptions } from '$lib/party/ops';

type Row = Pick<Turn, 'mine' | 'status' | 'songId'>;

/** The failed turn: the one on stage when it's yours (row 1), else your first `picking` turn in the line (row 6). */
export function failedTurnOf(
	onStage: string | null,
	lineOrder: readonly string[],
	turns: ReadonlyMap<string, Row>
): string | null {
	if (onStage) return onStage;
	return lineOrder.find((id) => turns.get(id)?.mine && turns.get(id)?.status === 'picking') ?? null;
}

/** The first other turn of yours in the line whose song is ready and isn't the failed one: its song is the one "Sing
 *  {title} instead" swaps in, and that later turn then leaves the line, so the song isn't yours twice (#5327). */
export function nextReadyOf(
	failed: { turnId: string; songId: string },
	lineOrder: readonly string[],
	turns: ReadonlyMap<string, Row>,
	ready: (songId: string) => boolean
): { turnId: string; songId: string } | null {
	for (const id of lineOrder) {
		const turn = turns.get(id);
		if (!turn?.mine || id === failed.turnId || turn.songId === failed.songId) continue;
		if (ready(turn.songId)) return { turnId: id, songId: turn.songId };
	}
	return null;
}

type Run = (op: RoomOp, o: RunOptions) => unknown;

/** "Sing {title} instead": swap the later turn's song into the failed one and, once that lands, take the later turn
 *  out (#5327). A stale refusal says nothing (the turn moved on). False when nothing was sent. */
export function singInstead(
	run: Run,
	failedTurnId: string,
	next: { turnId: string; songId: string },
	done: () => void
): boolean {
	const quiet = (code: ErrorCode) => (code === 'stale' ? null : undefined);
	const sent = run(
		{ op: 'line.swap', turnId: failedTurnId, songId: next.songId },
		{
			refusalCopy: quiet,
			onSettled: (ok) => {
				done();
				if (ok) run({ op: 'line.remove', turnId: next.turnId }, { refusalCopy: quiet });
			}
		}
	);
	return !!sent;
}
