// G-10's song, shared by the Song sheet and the phone's pushed Song page (ENC-NGSR-003): its detail (D-36), the live
// store copy over it, and what its primary is: Add, Sing with Jo, Swap it in, See it in the line, Add anyway, or
// Can't add tonight. Build it in a component's init: it holds the song in the store and loads the detail in effects.
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import type { Song, SongDetail } from '$lib/party/phone-view';
import { songViewOf, tagsOf } from '$lib/party/song-view';
import { AddSong } from '$lib/client/songs/add.svelte';
import { swapping } from '$lib/client/songs/swap.svelte';
import { playheadSec } from '$lib/playhead';
import { SAVED_CHANGED } from '$lib/client/playlists/save';
import { askableTurn } from '$lib/client/duet/duet';
import { ops } from '$lib/client/shell/session';
import { fullLineShown, placeLine, previewOf, primaryOf } from './song';
import { songDetail } from './detail';

export class SongModel {
	readonly #id: () => string;
	/** The detail (D-36): saved-in, and for a song that can't be made its alternatives. `undefined` while on the way. */
	detail = $state<SongDetail | null | undefined>(undefined);
	readonly adder = new AddSong();

	constructor(id: () => string) {
		this.#id = id;
		$effect(() => {
			const asked = id();
			this.detail = undefined;
			void this.load(asked);
		});
		// G-15's Undo tapped after Done changes which lists hold the song: "Saved" reads again (G-15 §7).
		$effect(() => {
			const again = (e: Event) => (e as CustomEvent<string>).detail === id() && void this.load(id());
			addEventListener(SAVED_CHANGED, again);
			return () => removeEventListener(SAVED_CHANGED, again);
		});
		$effect(() => party.hold([id()]));
	}

	async load(asked = this.#id()): Promise<void> {
		const res = await songDetail(asked);
		if (asked === this.#id()) this.detail = res.ok ? res.data : null;
	}

	/** The store's copy wins while it has one (live `song.upsert`, §7); else the detail's. */
	readonly song = $derived.by<Song | null>(() => {
		const base = this.detail?.song ?? null;
		const live = party.songs.get(this.#id());
		return base && live ? { ...base, state: live.state } : base;
	});
	readonly view = $derived(this.song ? songViewOf(this.song) : null);
	/** R5-19: the cant plate says it, so no "Can't make tonight" tag above it. */
	readonly tags = $derived(
		this.song
			? tagsOf(this.song)
					.filter((g) => g.label !== t.song.tag.cant)
					.slice(0, 3)
			: []
	);

	readonly #myPick = $derived.by(() => {
		const turnId = party.myTurns.find((tid) => party.turns.get(tid)?.songId === this.#id());
		if (!turnId) return null;
		const turn = party.turns.get(turnId);
		return {
			next: party.myTurns[0] === turnId,
			...(turn?.place != null ? { place: turn.place } : {}),
			...(turn?.etaMin != null ? { etaMin: turn.etaMin } : {})
		};
	});
	readonly #singing = $derived(
		!!party.now && [party.now.singer, party.now.partner].some((p) => p?.singerId === party.me?.singerId)
	);
	readonly #facts = $derived.by(() => {
		if (!this.song) return null;
		const now = party.now && { ...party.now, positionSec: playheadSec(party.now, party.serverNow()) };
		return {
			state: this.song.state,
			pick: this.#myPick,
			busy: party.myTurns.length > 0 || this.#singing,
			lastCall: !!party.room?.lastCall,
			left: party.lineOrder.length + (party.now ? 1 : 0),
			preview: previewOf({ lineOrder: party.lineOrder, turns: party.turns, songs: party.songs, now })
		};
	});
	readonly primary = $derived(this.#facts ? primaryOf(this.#facts) : null);
	/** G-21: while a pick is being swapped, a song you could add swaps in instead (not one you already have, nor a cant). */
	readonly swapFor = $derived(this.primary === 'add' || this.primary === 'late' ? swapping.at : null);
	readonly place = $derived(this.#facts ? placeLine(this.#facts) : null);
	/** #4515: the song is already someone else's turn in the line, so Sing with them comes first and Add mine after. Not
	 *  while you sing (core refuses the ask), nor in swap mode or at last call. */
	readonly held = $derived.by(() =>
		this.primary === 'add' && !this.swapFor && !this.#singing
			? askableTurn(
					party.lineOrder,
					party.turns,
					this.#id(),
					party.me?.singerId,
					(s) => !!party.people.get(s)?.here,
					party.now
				)
			: null
	);
	// #6174 (the TV's Between no longer says it, #6161): a song Add would make, while the box is nearly full. Sing with
	// joins a turn already in the line, so it doesn't show there.
	readonly full = $derived(
		!!this.song && !this.held && !!this.primary && fullLineShown(this.song.state, this.primary, party.room?.boxWarnings)
	);
	readonly holder = $derived(
		this.held ? (party.personView(this.held.singer.singerId)?.firstName ?? t.state.someone) : ''
	);

	/** Sing with: asks to join their turn (`duet.ask`); their yes or no comes as a toast. */
	ask(): boolean {
		if (!this.held) return false;
		ops()?.run({ op: 'duet.ask', turnId: this.held.id }, { message: t.toast.duet.asked(this.holder) });
		return true;
	}

	/** Adds the song; the toast follows on the ack (§6). True when the caller may close: a banned song's refusal popup
	 *  opens over it and closes back to this Add (D-49, G-06 §12). */
	add(): boolean {
		if (!this.view) return false;
		this.adder.add(this.view);
		return !this.song?.banned;
	}
}
