// G-05 §7's Add, for a screen to share: one `line.add` through the ops queue with a client-minted turn, Undo as its
// `line.remove`, and the toast read on the ack. `mine` is C2's (songs in your turns), `added` the 2 s tick.
// shortcut: Discover, G-07 and G-08 still carry their own copy of this; they move onto it in a follow-up.
import { SvelteSet } from 'svelte/reactivity';
import { t } from '$lib/copy';
import { durations } from '$lib/design/tokens';
import { party } from '$lib/party/store.svelte';
import { ops } from '$lib/client/shell/session';
import { toast } from '$lib/components/enc/toast/toast';
import { uuid } from '$lib/uuid';

export function songAdder() {
	const mine = $derived(
		new Set(party.myTurns.map((id) => party.turns.get(id)?.songId).filter((x): x is string => !!x))
	);
	const added = new SvelteSet<string>();
	const dup = () => toast.info(t.toast.add.dup);
	function add(song: { id: string; title: string; state: string }): void {
		if (mine.has(song.id)) return dup();
		const turnId = uuid();
		added.add(song.id);
		const untick = setTimeout(() => added.delete(song.id), durations.done);
		ops()?.run(
			{ op: 'line.add', turnId, songId: song.id },
			{
				// A banned song's reject opens G-06 §12's popup, which names it (D-49).
				title: song.title,
				apply: () => () => {
					clearTimeout(untick);
					added.delete(song.id);
				},
				inverse: { op: 'line.remove', turnId },
				message: () => {
					const turn = party.turns.get(turnId);
					// The Add started your song (an empty room): You're up says so (as songs/add.svelte.ts).
					if (party.now?.turnId === turnId) return '';
					if (song.state === 'prep') return t.toast.add.prep(song.title);
					if (turn?.place && turn.etaMin != null && party.myTurns[0] === turnId)
						return t.toast.add.placed(song.title, turn.place, turn.etaMin);
					return t.toast.add.later(song.title);
				}
			}
		);
	}
	return {
		get mine() {
			return mine;
		},
		added,
		add,
		dup
	};
}
