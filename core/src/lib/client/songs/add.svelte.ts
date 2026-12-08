// Add a song to your picks (G-05 §7, shared by G-06 to G-11): one `line.add` through the ops queue with a client-minted
// `turnId`. The card ticks at once (C2 `added`, for motion.duration.done); after the ack the toast names your place, or
// the prep or later sentence, and its Undo removes that turn. A song already yours says so and sends nothing. Offline
// the Add waits on the phone (AR-23).
import { SvelteSet } from 'svelte/reactivity';
import { t } from '$lib/copy';
import { durations } from '$lib/design/tokens';
import { party } from '$lib/party/store.svelte';
import type { SongView } from '$lib/party/types';
import { ops } from '$lib/client/shell/session';
import { toast } from '$lib/components/enc/toast/toast';
import { swapIn, swapping } from './swap.svelte';
import { uuid } from '$lib/uuid';

export class AddSong {
	/** Songs ticked "Added" for 2 s after a tap. */
	readonly added = new SvelteSet<string>();
	/** Songs already in your turns: C2's `mine`. */
	readonly mine = $derived(
		new SvelteSet(party.myTurns.map((id) => party.turns.get(id)?.songId).filter((x): x is string => !!x))
	);

	add(song: SongView): void {
		if (this.mine.has(song.id)) return this.dup();
		// G-21: while a pick is being swapped, Add puts this song in its place.
		if (swapping.at) return swapIn(song);
		const turnId = uuid();
		this.added.add(song.id);
		const untick = setTimeout(() => this.added.delete(song.id), durations.done);
		ops()?.run(
			{ op: 'line.add', turnId, songId: song.id },
			{
				// A banned song's reject opens G-06 §12's popup, which names it (D-49).
				title: song.title,
				apply: () => () => {
					clearTimeout(untick);
					this.added.delete(song.id);
				},
				// G-05 §6: Undo removes the new turn (the server signs no token for an Add).
				inverse: { op: 'line.remove', turnId },
				// Read after the ack's deltas are in (the queue's settleMs): the server has given the place and eta.
				message: () => {
					const turn = party.turns.get(turnId);
					// In an empty room the Add starts your song: You're up says so, and the toast would cover its heading.
					if (party.now?.turnId === turnId) return '';
					// D-12: with nothing to make it, the song waits in your place; "Getting it ready" would not be true.
					if (song.state === 'held' || turn?.status === 'held') return t.toast.add.held(song.title);
					if (song.state === 'prep') return t.toast.add.prep(song.title);
					if (turn?.place && turn.etaMin != null && party.myTurns[0] === turnId)
						return t.toast.add.placed(song.title, turn.place, turn.etaMin);
					return t.toast.add.later(song.title);
				}
			}
		);
	}

	dup(): void {
		toast.info(t.toast.add.dup);
	}
}
