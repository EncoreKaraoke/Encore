// G-21 Swap (and G-20's failed row): the turn being swapped while you pick its replacement on Discover. Client state,
// not a route (G-05 §5): Discover shows its plate, an Add or the song sheet's Swap it in sends `line.swap` (D-04, D-38)
// and opens the drawer at The line; leaving Discover ends it with no op.
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { page } from '$app/state';
import { t } from '$lib/copy';
import type { SongState } from '$lib/contract/state';
import { ops } from '$lib/client/shell/session';
import { openDrawer, sheetToDrawer } from '$lib/client/shell/history.svelte';
import { layout } from '$lib/client/layout.svelte';
import { toast } from '$lib/components/enc/toast/toast';
import Restart from '$lib/components/enc/icons/Restart.svelte';

/** `fromTurn`: G-25's Pick another song, so the pick goes back to the `/turn` entry rather than to The line. */
let current = $state<{ turnId: string; title: string; fromTurn?: boolean } | null>(null);

/** The turn being swapped and its song's title, or null. */
export const swapping = {
	get at() {
		return current;
	}
};

/** From the line: the drawer's entry gives way to Discover (Back goes to the page under it), in swap mode. */
export async function startSwap(turnId: string, title: string): Promise<void> {
	await goto(resolve('/'), { replaceState: true });
	// Set once the drawer is gone: opening the drawer over Discover ends swap mode.
	current = { turnId, title };
	// On the phone the hero's swap line says it (ENC-NGRM-003), so no toast repeats it.
	if (layout.canvas) toast.info(t.toast.mineSwapPick, { icon: Restart });
}

/** G-25 §6: from Song didn't play, Discover is pushed (Back returns to `/turn`), in swap mode for that turn. No
 *  toast: the plate says it (less text). On the wide canvas the band's Pick another is already beside Discover
 *  (ENC-NGW-004): Discover takes this entry's place, and Cancel stays there. */
export async function startTurnSwap(turnId: string, title: string): Promise<void> {
	const canvas = layout.canvas;
	await goto(resolve('/'), { replaceState: canvas });
	current = { turnId, title, fromTurn: !canvas };
}

export function cancelSwap(): void {
	current = null;
}

/** The plate's Cancel. A turn swap goes back to its turn (G-25 §1, a push: Back is Discover again). */
export function cancelPlate(): void {
	const fromTurn = current?.fromTurn;
	cancelSwap();
	if (fromTurn) void goto(resolve('/turn'));
}

/** The picked song takes the turn's place; a refusal (it can't be made, the pick limit) keeps swap mode. Only a ready
 *  song swaps in (#5325): any other says so and keeps swap mode, with no op (the server refuses it too). */
export function swapIn(song: { id: string; title: string; state: SongState }): void {
	const at = current;
	if (!at) return;
	if (song.state !== 'ready') {
		toast.info(t.toast.swapNotReady(song.title));
		return;
	}
	ops()?.run(
		{ op: 'line.swap', turnId: at.turnId, songId: song.id },
		{
			apply: () => {
				current = null;
				return () => (current = at);
			},
			message: at.fromTurn ? t.toast.swapped(song.title) : t.toast.mineSwapped(song.title),
			// G-25 §8 (DL-BLD-193): the server's `cant_make` says what the ready check says, not the generic line.
			refusalCopy: (code) => (code === 'cant_make' ? t.toast.swapNotReady(song.title) : undefined),
			// G-25: once it lands, back to the turn's own entry, which re-resolves (the #4980 ruling on AT-03: Back then
			// reaches the page before the turn, with no second `/turn`). Past the song sheet too when the pick came from
			// it. A refusal keeps you on Discover, still picking.
			...(at.fromTurn ? { onSettled: (ok: boolean) => void (ok && history.go(page.state.sheet ? -2 : -1)) } : {})
		}
	);
	if (at.fromTurn) return;
	if (page.state.sheet) sheetToDrawer('line');
	else if (layout.canvas) {
		// Wide: `openDrawer` toggles, so a side panel already at The line would close; it is opened there instead.
		layout.drawerAt = 'line';
		layout.panelOpen = true;
	} else openDrawer('line');
}
