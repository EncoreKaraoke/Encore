// G-13 (D-08, AR-22, AR-23c): one playlist, read from `GET /api/me/playlists/{id}` and kept on the phone for its
// owner. Move and remove show at once, then go as `PUT …/items` with an `Idempotency-Key`; the reply's order wins,
// and a failure rolls back. Offline they wait on the phone, in order, and are sent once after the reconnect.
import type { Playlist, PlaylistItem, PlaylistItemOp } from '$lib/contract';
import { api, request } from '$lib/party/api';
import { party } from '$lib/party/store.svelte';
import { offlineNow, phoneOwner } from './cache';
import { applyOp, readList, readPending, writeList, writePending } from './playlist';
import { uuid } from '$lib/uuid';

export type PlaylistStatus = 'loading' | 'ready' | 'gone' | 'failed';
type ItemsReply = { items: PlaylistItem[]; undo?: string };
/** What an op came to: the server's answer, waiting on the phone, or refused. */
export type OpResult = { ok: true; undo?: string } | { ok: 'queued' } | { ok: false; code: string };

const storage = () => (typeof localStorage === 'undefined' ? undefined : localStorage);
// Before the first snapshot (a cold load offline), the owner this phone last knew, so its list and edits still work.
const owner = () => phoneOwner(party.me, storage(), offlineNow(party.connection));

export class OnePlaylist {
	readonly id: string;
	pl = $state<Playlist | null>(null);
	status = $state<PlaylistStatus>('loading');
	#fetch: typeof fetch;
	#owner: string | null = null;
	/** The server's items as last read or answered, and the edits sent and not yet answered (#4028). */
	#server: PlaylistItem[] | null = null;
	#sending = new Map<string, PlaylistItemOp>(); // eslint-disable-line svelte/prefer-svelte-reactivity -- bookkeeping, never rendered

	constructor(id: string, fetcher: typeof fetch = fetch) {
		this.id = id;
		this.#fetch = fetcher;
	}

	async load(): Promise<void> {
		if (owner() !== this.#owner) {
			const was = this.#owner;
			this.#owner = owner();
			// `me` arriving after the page's first read is not someone else (that read was this phone's own): its list is
			// kept and saved as theirs. Anyone else on the phone now: the last person's list goes before anything is drawn.
			if (was === null && this.pl) writeList(storage(), this.#owner, this.id, this.pl);
			else this.pl = readList(storage(), this.#owner, this.id);
		}
		const body = await api.get<Playlist>(`/api/me/playlists/${encodeURIComponent(this.id)}`, this.#fetch);
		if (!body.ok) {
			// D-08: someone else's list is the same 404 as one that doesn't exist.
			if (body.code === 'not_found' || body.code === 'not_yours') {
				this.pl = null;
				this.status = 'gone';
				writeList(storage(), this.#owner, this.id, null);
			} else this.status = this.pl ? 'ready' : 'failed';
			return;
		}
		// Edits still waiting on the phone stay shown over what the server has.
		this.#server = body.data.items;
		this.#set(body.data);
		this.#items(this.#over(body.data.items));
		this.status = 'ready';
	}

	/** `items` with this list's edits still waiting on the phone, then those on their way, applied in order. */
	#over(items: PlaylistItem[]): PlaylistItem[] {
		const waiting = readPending(storage(), this.#owner).filter((p) => p.playlistId === this.id);
		return [...waiting.map((p) => p.op), ...this.#sending.values()].reduce(applyOp, items);
	}

	/** Apply at once, then send. Offline (`online` false) it waits on the phone. */
	async run(op: PlaylistItemOp, online: boolean): Promise<OpResult> {
		const before = this.pl;
		if (before) {
			this.#server ??= before.items;
			this.#items(applyOp(before.items, op));
		}
		const opId = uuid();
		const who = owner();
		if (!online && who) {
			writePending(storage(), [...readPending(storage(), who), { opId, owner: who, playlistId: this.id, op }]);
			return { ok: 'queued' };
		}
		this.#sending.set(opId, op);
		const r = await this.#send(op, opId);
		this.#sending.delete(opId);
		if (!r.ok) {
			// Only this edit comes back out: the server's last answer, with the other edits still on their way on top,
			// so a later edit the server already took stays.
			if (this.#server) this.#items(this.#over(this.#server));
			if (r.code === 'stale') void this.load();
		}
		return r;
	}

	/** The toast's Undo of a move or remove (#5026): never queued offline, as #5019's rule (the toast holds it until the
	 *  socket is back), then sent once. `tooLate` when its token ran out; a `stale` list reloads and says nothing. */
	async undo(token: string): Promise<'done' | 'tooLate' | 'failed'> {
		const r = await this.run({ op: 'undo', undo: token }, true);
		if (r.ok || r.code === 'stale') return 'done';
		return r.code === 'undo_expired' ? 'tooLate' : 'failed';
	}

	/** After a reconnect: the waiting edits, in order, each once with its own key. A refused one is dropped. */
	async flush(): Promise<boolean> {
		const who = owner();
		const mine = readPending(storage(), who).filter((p) => p.playlistId === this.id);
		if (!mine.length) return true;
		let clean = true;
		for (const p of mine) {
			const r = await this.#send(p.op, p.opId);
			if (r.ok === false && r.code === 'offline') return true;
			if (!r.ok) clean = false;
			writePending(
				storage(),
				readPending(storage(), who).filter((q) => q.opId !== p.opId)
			);
		}
		await this.load();
		return clean;
	}

	async #send(op: PlaylistItemOp, opId: string): Promise<OpResult> {
		const body = await request<ItemsReply>(
			`/api/me/playlists/${encodeURIComponent(this.id)}/items`,
			{ method: 'PUT', headers: { 'idempotency-key': opId }, body: JSON.stringify(op) },
			this.#fetch
		);
		// The box never took it (no network, or core still starting): it waits on the phone, as offline (#3979).
		if (!body.ok && (body.code === 'network' || body.code === 'starting')) return { ok: false, code: 'offline' };
		if (!body.ok) return { ok: false, code: body.code };
		// The server's order wins.
		this.#server = body.data.items;
		this.#items(body.data.items);
		return body.data.undo ? { ok: true, undo: body.data.undo } : { ok: true };
	}

	#items(items: PlaylistItem[]): void {
		if (this.pl) this.#set({ ...this.pl, items, count: items.length });
	}

	#set(pl: Playlist): void {
		this.pl = pl;
		writeList(storage(), this.#owner, this.id, pl);
	}
}
