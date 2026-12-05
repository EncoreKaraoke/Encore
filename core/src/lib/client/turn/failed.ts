// G-25 §7: which turn failed, and the ready song of yours to sing instead. Pure, so it is unit-tested. The failed
// song is `cant` for the rest of the night (D-11), so it is never offered.
import type { Turn } from '$lib/contract/state';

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

/** The first other turn of yours in the line whose song is ready and isn't the failed one. */
export function nextReadyOf(
	failed: { turnId: string; songId: string },
	lineOrder: readonly string[],
	turns: ReadonlyMap<string, Row>,
	ready: (songId: string) => boolean
): string | null {
	for (const id of lineOrder) {
		const turn = turns.get(id);
		if (!turn?.mine || id === failed.turnId || turn.songId === failed.songId) continue;
		if (ready(turn.songId)) return turn.songId;
	}
	return null;
}
