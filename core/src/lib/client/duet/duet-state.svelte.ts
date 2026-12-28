// G-28 Sing together for one song, shared by the Who with sheet and the phone's pushed page (ENC-NGSR-004): the song,
// the people you can ask, and the ask itself, one `line.add` with the partner (D-04, D-07). Offline the screens dim it
// with the reason; a tap that beats the dim waits on this phone as any own op does (AR-23).
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import { songName } from '$lib/client/song/detail';
import { toast } from '$lib/components/enc/toast/toast';
import { ops } from '$lib/client/shell/session';
import { uuid } from '$lib/uuid';
import { askOf, whoOf, type DuetPick } from './duet';

export type Ask = Exclude<DuetPick, null>;

export class DuetState {
	#id: () => string;
	#fetched = $state<{ title: string; artist: string } | null>(null);
	/** The song: the store's copy when it has one (live), else the detail's (D-36). */
	song = $derived.by(() => party.songs.get(this.#id()) ?? this.#fetched);
	/** Everyone you can ask, in the sheet's order. */
	views = $derived.by(() =>
		whoOf(party.people.values(), party.me?.singerId, party.now)
			.map((p) => party.personView(p.singerId))
			.filter((v) => v !== null)
	);
	online = $derived(party.connection === 'online');
	/** The song is already one of your turns. */
	mine = $derived.by(() => party.myTurns.some((tid) => party.turns.get(tid)?.songId === this.#id()));

	/** Construct it while the screen initialises (it owns effects). */
	constructor(id: () => string) {
		this.#id = id;
		$effect(() => party.hold([id()]));
		$effect(() => {
			const asked = id();
			if (party.songs.has(asked)) return;
			// On a failure the screen goes on without the song's name.
			void songName(asked).then((n) => {
				if (n && asked === id()) this.#fetched = n;
			});
		});
	}

	/** The person a pick names, or null for the open call. */
	personOf(pick: Ask) {
		return pick === 'open' ? null : (this.views.find((v) => v.id === pick) ?? null);
	}

	/** Ask `pick`: `null` with no song yet, `mine` when it's already in your songs (§5: it says so and sends nothing),
	 *  else `sent`. `turn`: your song already in the line (Your song, ENC-NGNOW-005), so the ask goes on it as
	 *  `duet.invite` or `duet.open`. `onSettled` is told once the server has answered. `queued`: the socket dropped
	 *  before the tap, so the ask waits on this phone (AR-23) or was refused, and `onSettled` is never told. */
	send(pick: Ask, o: { turn?: string; onSettled?: (ok: boolean) => void } = {}): 'sent' | 'queued' | 'mine' | null {
		const song = this.song;
		if (!song) return null;
		if (this.mine && !o.turn) {
			toast.info(t.errors.duplicate);
			return 'mine';
		}
		const title = song.title;
		const me = party.people.get(party.me?.singerId ?? '')?.firstName ?? party.me?.name ?? '';
		const message =
			pick === 'open'
				? t.toast.duet.posted(me, title)
				: t.toast.duet.inviteSent(this.personOf(pick)?.firstName ?? '', title);
		const ask = askOf(pick);
		const run = ops();
		const live = run?.online === true;
		const id = run?.run(
			!o.turn
				? { op: 'line.add', turnId: uuid(), songId: this.#id(), partner: ask }
				: ask.kind === 'open'
					? { op: 'duet.open', turnId: o.turn }
					: { op: 'duet.invite', turnId: o.turn, to: ask.to },
			{ title, message, onSettled: o.onSettled }
		);
		return live && id ? 'sent' : 'queued';
	}
}
