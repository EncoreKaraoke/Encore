// Add a song to your picks (G-05 §7): one `line.add` through the ops queue with a client-minted `turnId`. Every Add on
// the phone is this one: Discover, Search, See all, a crate, a playlist, the song sheet, Surprise me and The line's
// grabs. The card ticks at once (C2 `added`, for motion.duration.done); after the ack the toast is ./add-message.ts's,
// and its Undo removes that turn. A song already yours says so and sends nothing. Offline the Add waits on the phone
// (AR-23).
import { SvelteSet } from 'svelte/reactivity';
import { t } from '$lib/copy';
import { durations } from '$lib/design/tokens';
import { party } from '$lib/party/store.svelte';
import { offlineNow } from '$lib/party/connection-banner.svelte';
import type { SongView } from '$lib/party/types';
import { ops } from '$lib/client/shell/session';
import { openDrawer } from '$lib/client/shell/history.svelte';
import { layout } from '$lib/client/layout.svelte';
import { toast } from '$lib/components/enc/toast/toast';
import { swapIn, swapping } from './swap.svelte';
import { addMessage } from './add-message';
import { uuid } from '$lib/uuid';
import { here } from '$lib/client/wide/here';

export class AddSong {
	/** Songs ticked "Added" for 2 s after a tap. */
	readonly added = new SvelteSet<string>();
	/** Songs already in your turns: C2's `mine`. */
	readonly mine = $derived(
		new SvelteSet(party.myTurns.map((id) => party.turns.get(id)?.songId).filter((x): x is string => !!x))
	);

	/** `playlistId`: added from that playlist of yours, which then sorts first (NEW-07). */
	add(song: Pick<SongView, 'id' | 'title' | 'state'>, playlistId?: string): void {
		if (this.mine.has(song.id)) return this.dup();
		// One saved on this phone offline counts too, or a second tap books the song twice (#4173). It isn't in the
		// line yet, after a cold load too, so See the line would show nothing: offline it says where it is (#5348).
		if (ops()?.adding(song.id)) return offlineNow(party.connection) ? toast.info(here(t.line.offlineMine)) : this.dup();
		// G-21: while a pick is being swapped, Add puts this song in its place.
		if (swapping.at) return swapIn(song);
		const turnId = uuid();
		this.added.add(song.id);
		const untick = setTimeout(() => this.added.delete(song.id), durations.done);
		ops()?.run(
			{ op: 'line.add', turnId, songId: song.id, ...(playlistId ? { playlistId } : {}) },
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
					const started = party.now?.turnId === turnId;
					// ENC-NGW-002 (F-101): on the canvas every Add lands on "Added · round N · See", in place of the phone's
					// sentence and Undo. shortcut: See opens your songs in the Line; open Your song once ENC-NGW-008 has it.
					if (layout.canvas && turn && !started) {
						toast.action(t.wide.added(turn.round), { label: t.wide.see, onaction: seeMine });
						return '';
					}
					return addMessage(song, turn, { started, first: party.myTurns[0] === turnId });
				}
			}
		);
	}

	/** G-05 §6, AT-13 (#4910): "Already in your songs", with See the line opening The line at Mine (AR-33). */
	dup(): void {
		toast.action(t.errors.duplicate, { label: t.toast.seeLine, onaction: seeMine });
	}
}

function seeMine(): void {
	layout.lineView = 'mine';
	// A wide panel already at The line stays open: openDrawer would close it.
	if (!(layout.canvas && layout.panelOpen && layout.drawerAt === 'line')) openDrawer('line');
}
