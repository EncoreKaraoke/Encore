// Where the MASTER playhead goes when the room reports a position. The guide rides inside the master as channels 2/3 of
// one 4-channel file, so there is one decoder, one playhead and no inter-element drift.

// How far the room's reported position must sit from the playhead before it counts as a JUMP rather than telemetry: the
// ~4Hz feed and every pause/resume carry a position, so acting on small deltas fights the playhead continuously.
export const SEEK_JUMP_SEC = 1.5;

/** Shared by both places that reposition the master, so the tolerance cannot drift between call sites. */
export const PLAYHEAD_ALIGN_SEC = 0.04;

/** #4419: after a MOVE of the room's playhead (a new `headRev` in the same state: a seek, a restart), how far the room's
 *  place may sit from the playhead before the master goes there. Under SEEK_JUMP_SEC, so a short seek lands (a seek of
 *  0.55 s while paused was dropped, and the resume played from the old place); over a LAN's upstream lag, so #4226's
 *  re-anchor on the TV's own report, a move too, seeks nothing: it puts the room where the report was heard, about
 *  that lag behind the audio. A Play on a song already playing would be a move a whole report behind, so core makes
 *  it no move at all (player.ts). */
export const MOVE_SEEK_SEC = 0.25;

/**
 * THE ZERO FIXED POINT. `restart` writes the integer literal 0 while the song plays on, so a restart under
 * `SEEK_JUMP_SEC` into the song would read as sub-threshold telemetry and never rewind; telemetry cannot report 0 unless
 * the song really is at ~0, where seeking is a no-op. The exact EQUALITY is load-bearing: a future writer COMPUTING a
 * near-zero restart target falls outside the clause and needs its own reason to seek.
 */
export function seekPlan(masterSec: number, targetSec: number, moved = false): boolean {
	// A NaN target reaching `currentTime` throws.
	if (!Number.isFinite(masterSec) || !Number.isFinite(targetSec)) return false;

	const restartToZero = targetSec === 0 && masterSec > PLAYHEAD_ALIGN_SEC;
	return Math.abs(masterSec - targetSec) > (moved ? MOVE_SEEK_SEC : SEEK_JUMP_SEC) || restartToZero;
}
