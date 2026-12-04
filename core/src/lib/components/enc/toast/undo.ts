// How a toast's Undo reaches the box (02 C9, C-TST-02): the inverse operation, never a snapshot restore (AR-24).
import type { PlaybackOp, UndoToken } from '$lib/contract/ops';

export type UndoOp =
	| { kind: 'line'; token: UndoToken }
	| { kind: 'playlist' | 'crate'; id: string; undo: string }
	| { kind: 'person' | 'screen' | 'night' | 'host'; undo: string }
	| { kind: 'inverse'; op: PlaybackOp; guardTurnId: string }
	| { kind: 'local'; run: () => void };

/** What sending an Undo came to: done, or too late with the reason ("the song has changed"). */
export type UndoResult = { ok: true } | { ok: false; why: string };
export type UndoSender = (op: Exclude<UndoOp, { kind: 'local' }>) => Promise<UndoResult>;

let sender: UndoSender | null = null;

/** The client layout hands over how Undo is sent (the socket's line.undo, the HTTP restores) and its stale check
 *  (R3-01). shortcut: until a screen calls this, a non-local Undo shows Couldn't save. */
export function setUndoSender(fn: UndoSender | null): void {
	sender = fn;
}

/** A local Undo runs on the phone; the rest go to the sender. `null` when none is set. */
export async function sendUndo(op: UndoOp): Promise<UndoResult | null> {
	if (op.kind === 'local') {
		op.run();
		return { ok: true };
	}
	return sender ? sender(op) : null;
}
