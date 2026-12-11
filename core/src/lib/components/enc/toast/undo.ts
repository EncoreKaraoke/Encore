// How a toast's Undo reaches the box (02 C9, C-TST-02): the inverse operation, never a snapshot restore (AR-24).
import type { PlaybackOp, UndoToken } from '$lib/contract/ops';
import type { Phase } from '$lib/contract/state';

// Deviation from 02 C9: `person` and `screen` carry the id their restore route names; `line` may carry the turn on
// stage when the toast was made, so a song change reads as too late before anything is sent (S-05 §7, R3-01).
export type UndoOp =
	| { kind: 'line'; token: UndoToken; onStage?: string | null }
	| { kind: 'playlist' | 'crate' | 'person' | 'screen'; id: string; undo: string }
	| { kind: 'night' | 'host'; undo: string }
	| { kind: 'inverse'; op: PlaybackOp; guardTurnId: string }
	/** H-08: the phase it switched from, put back by `PUT /api/room/phase`. */
	| { kind: 'phase'; phase: Phase }
	/** G-16: Add all's new turns out again in one step, by `POST …/add-all/undo` (#5456). */
	| { kind: 'add-all'; id: string; turnIds: string[] }
	/** `offline`: it works with the socket down (an op the queue holds, or this phone's own state); every other Undo
	 *  waits offline (S-05 §6). */
	| { kind: 'local'; run: () => void; offline?: true };

/** What sending an Undo came to: done, too late with the reason ("the song has changed"), or refused with a line of
 *  its own (the singer's cap, #4743), or locked by the host, which C-24's sheet says, so the toast just closes (#4985). */
export type UndoResult =
	/** `said`: the line a screen reader hears once it worked (G-21-AT-06). */
	{ ok: true; said?: string } | { ok: false; why: string } | { ok: false; line: string } | { ok: false; locked: true };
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
