// #4629: what the TV does with a song's pending `ended` or `failed` when its socket opens again. Plain TS, so the unit
// suite reads it without a page.

/** A song's `ended` or `failed` still unsent: said once by its element, pending until the room moves off the song. */
export type Unsent = { status?: string; entryId?: string } | null;

/**
 * A `failed` for the song still on stage may have been measured on a link already gone (a route lost with the network
 * still up reads as online), so it is dropped and the song is tried again: one that truly can't play fails again
 * after a full watch with the link up. The retry runs before any re-send, so an old verdict doesn't race it.
 * Returns what is still pending.
 */
export function reopen(
	unsent: Unsent,
	onStage: string | undefined,
	io: { relink: () => void; send: (frame: object) => void }
): Unsent {
	const pending = unsent?.status === 'failed' && unsent.entryId === onStage ? null : unsent;
	// Cleared before the relink: a `failed` the relink's fresh watch reports is a new verdict, sent by `send` itself.
	io.relink();
	if (pending) io.send(pending);
	return pending;
}
