// G-15's lists for one song (D-08), shared by the Save sheet and the phone's pushed Save page (ENC-NGSR-004): which of
// your lists hold it, a tick that saves at once and toasts with Undo, and New playlist with the song in first. Each tick
// is its list's own, so a tap on another list still toggles it (§11). Offline a tick waits on the own-edit queue
// ("Saved on this phone", AR-23c); after a reconnect the queue sends it and the lists are read again.
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import type { PlaylistItem, PlaylistItemOp, PlaylistSummary } from '$lib/party/phone-view';
import { api, request } from '$lib/party/api';
import Close from '$lib/components/enc/icons/Close.svelte';
import Heart from '$lib/components/enc/icons/Heart.svelte';
import { toast } from '$lib/components/enc/toast/toast';
import { ops } from '$lib/client/shell/session';
import { uuid } from '$lib/uuid';
import {
	PENDING_ITEM,
	itemFor,
	itemsPath,
	keepOrder,
	refusalOf,
	removeUndo,
	savedChanged,
	ticked,
	undoRefusalOf,
	withWaiting
} from './save';

type Answer = { items: PlaylistItem[]; undo?: string };

export class SaveState {
	lists = $state<PlaylistSummary[] | null>(null);
	failed = $state(false);
	/** The lists whose save is on its way. */
	busy = $state<string[]>([]);
	readonly songId: string;

	/** Construct it while the screen initialises (it owns the reconnect's effect); it reads the lists at once. */
	constructor(songId: string) {
		this.songId = songId;
		void this.load();
		let wasOnline = true;
		$effect(() => {
			const now = this.online;
			if (now && !wasOnline) void Promise.resolve(ops()?.replay()).then(() => this.load());
			wasOnline = now;
		});
	}

	get online(): boolean {
		return party.connection === 'online';
	}

	/** Read the lists again; a read while open keeps the rows' order. */
	async load(): Promise<void> {
		this.failed = false;
		const res = await api.get<PlaylistSummary[]>(`/api/me/playlists?songId=${encodeURIComponent(this.songId)}`);
		if (res.ok)
			this.lists = keepOrder(
				this.lists,
				withWaiting(res.data, this.songId, (path) => ops()?.waiting(path) ?? [])
			);
		else this.failed = true;
	}

	/** The server's answer, or the code it refused with. */
	async #send(listId: string, op: PlaylistItemOp): Promise<Answer | string> {
		const res = await request<Answer>(itemsPath(listId), {
			method: 'PUT',
			headers: { 'idempotency-key': uuid() },
			body: JSON.stringify(op)
		});
		return res.ok ? res.data : res.code;
	}

	/** Set list `pl` to hold the song or not, at once; the server's answer settles it, a failure puts that list back.
	 *  A tap on a list whose last one is on its way is ignored; the other lists still toggle (§11). */
	async toggle(pl: PlaylistSummary): Promise<void> {
		const songId = this.songId;
		if (!this.lists || this.busy.includes(pl.id)) return;
		const was = pl.containsItemId ?? null;
		// Ticked by a `duplicate` whose lists never came back, or waiting on this phone: its item is not known, so read
		// them (online), don't send.
		if (was === PENDING_ITEM) return void (this.online && this.load());
		const adding = !was;
		const op: PlaylistItemOp = adding ? { op: 'add', songId } : { op: 'remove', itemId: was! };
		this.lists = ticked(this.lists, pl.id, adding ? PENDING_ITEM : null);
		// Offline the tick waits on the own-edit queue, which says Saved on this phone (AR-23c); no Undo then.
		if (!this.online) {
			if (!(await ops()?.write('PUT', itemsPath(pl.id), op)) && this.lists) this.lists = ticked(this.lists, pl.id, was);
			return;
		}
		this.busy = [...this.busy, pl.id];
		const answer = await this.#send(pl.id, op);
		this.busy = this.busy.filter((id) => id !== pl.id);
		// Already in it from another phone: it is ticked, no error (§11).
		if (answer === 'duplicate') return void this.load();
		if (typeof answer === 'string') {
			if (this.lists) this.lists = ticked(this.lists, pl.id, was);
			toast.fail(refusalOf(answer).text);
			return;
		}
		const itemId = itemFor(answer.items, songId);
		const back = removeUndo(answer.undo);
		this.lists = ticked(this.lists!, pl.id, itemId);
		const name = pl.name;
		if (adding)
			toast.undo(
				t.playlist.toast.savedTo(name),
				{ kind: 'local', run: () => void this.#undoTo(pl.id, itemId ? { op: 'remove', itemId } : null) },
				{ icon: Heart }
			);
		else if (back)
			toast.undo(
				t.playlist.toast.removedFrom(name),
				{ kind: 'local', run: () => void this.#undoTo(pl.id, back) },
				{ icon: Close }
			);
	}

	/** Undo: the inverse op (the new item out, or the removed one back at its place, D-08). */
	async #undoTo(listId: string, op: PlaylistItemOp | null): Promise<void> {
		// A list whose own save is still on its way can't take the Undo now: say so rather than nothing (#5297).
		if (!op || this.busy.includes(listId)) return void toast.fail(t.state.couldntSave);
		// The list is busy while its Undo is on the way, so a tap on it can't interleave with it (#5030).
		this.busy = [...this.busy, listId];
		const answer = await this.#send(listId, op);
		this.busy = this.busy.filter((id) => id !== listId);
		savedChanged(this.songId);
		// The song already back in it (`duplicate`) is what the Undo asked for. Any other refusal says why (#5297).
		if (typeof answer === 'string') {
			if (answer !== 'duplicate') {
				const say = undoRefusalOf(answer);
				if (say.info) toast.info(say.text);
				else toast.fail(say.text);
			}
			return void this.load();
		}
		if (this.lists) this.lists = ticked(this.lists, listId, itemFor(answer.items, this.songId));
	}

	/** New playlist named `name` with the song in first (G-14's song mode), then the lists read again with it ticked.
	 *  Online only: a list needs a server id (AR-23c). False when the list wasn't made, so the field keeps the name. A list made whose song
	 *  didn't go in toasts Couldn't save and closes the field; the empty list stays, as one you made yourself. */
	async create(name: string, title: string): Promise<boolean> {
		const made = await api.post<PlaylistSummary>('/api/me/playlists', { name }).catch(() => null);
		if (!made?.ok) {
			toast.fail(made?.code === 'rate_limited' ? t.errors.rate_limited : t.state.couldntSave);
			return false;
		}
		const put = await this.#send(made.data.id, { op: 'add', songId: this.songId });
		await this.load();
		if (typeof put === 'string') toast.fail(t.state.couldntSave);
		else toast.info(t.playlist.toast.savedNew(title, made.data.name), { icon: Heart });
		return true;
	}
}
