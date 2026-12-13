// The toast on an Add's ack (G-05 §7), read after the ack's deltas are in: the server has given the turn its place and
// eta. Every Add on the phone goes through AddSong (./add.svelte.ts), which asks this.
import { t } from '$lib/copy';
import type { SongState } from '$lib/contract';
import type { TurnView } from '$lib/party/types';

export function addMessage(
	song: { title: string; state: SongState },
	turn: (Pick<TurnView, 'status' | 'place' | 'etaMin'> & { readyMin?: number }) | undefined,
	/** `started`: the Add started your song (an empty room). `first`: the new turn is your next one. */
	at: { started: boolean; first: boolean }
): string {
	// You're up says so, and the toast would cover its heading.
	if (at.started) return '';
	// D-12: with nothing to make it, the song waits in your place; "Getting it ready" would not be true.
	if (song.state === 'held' || turn?.status === 'held') return t.toast.add.held(song.title);
	if (song.state === 'prep') return t.toast.add.prep(song.title, turn?.readyMin);
	if (turn?.place && turn.etaMin != null && at.first) return t.toast.add.placed(song.title, turn.place, turn.etaMin);
	return t.toast.add.later(song.title);
}
