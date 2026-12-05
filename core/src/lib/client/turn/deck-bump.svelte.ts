// Proposal 14 on the new screens: the one line a guest is owed when their On deck goes to someone else, and the lost
// turn's heads-up buzz re-armed for when it comes back. Mounted by EncShell, so every (client) and (moment) page has it.
import { party } from '$lib/party/store.svelte';
import { ops } from '$lib/client/shell/session';
import { toast } from '$lib/components/enc/toast/toast';
import { rearmBuzz } from '$lib/on-deck';
import { deckBumpNotice } from '$lib/phrasing/turn-phrasing';
import { deckBumpStep } from './deck-bump';

// shortcut: "I moved the line" is this phone's last `line.*` op within this window; a per-op flag from the store
// would be exact, if a self-caused bump is ever still told.
const SELF_MOVED_MS = 5_000;

export function useDeckBump(): void {
	// Plain, not $state: my On deck turn as of the last update.
	let was: string | null = null;
	$effect(() => {
		const room = { lineOrder: party.lineOrder, turns: party.turns, now: party.now, meId: party.me?.singerId ?? null };
		const { deck, bump } = deckBumpStep(was, room, Date.now() - (ops()?.lineOpAt ?? 0) < SELF_MOVED_MS);
		if (bump && was) {
			rearmBuzz(was);
			toast.info(deckBumpNotice(party.personView(bump.singerId)?.name ?? 'Someone', bump.youreNext));
		}
		was = deck;
	});
}
