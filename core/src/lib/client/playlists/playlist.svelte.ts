// G-13 (D-08, AR-22, AR-23c): one playlist, read from `GET /api/me/playlists/{id}` and kept on the phone for its
// owner. Move and remove show at once, then go as `PUT …/items` with an `Idempotency-Key`; the reply's order wins,
// and a failure rolls back. Offline they wait on the phone, in order, and are sent once after the reconnect.
import type { ApiError, ApiOk, Playlist, PlaylistItem, PlaylistItemOp } from '$lib/contract';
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
		try {
			const res = await this.#fetch(`/api/me/playlists/${encodeURIComponent(this.id)}`);
			const body = (await res.json()) as ApiOk<Playlist> | ApiError;
			if (!body.ok) {
				// D-08: someone else's list is the same 404 as one that doesn't exist.
				if (body.code === 'not_found' || body.code === 'not_yours') {
					this.pl = null;
					this.status = 'gone';
					writeList(storage(), this.#owner, this.id, null);
					return;
				}
				throw new Error(body.code);
			}
			// Edits still waiting on the phone stay shown over what the server has.
			const waiting = readPending(storage(), this.#owner).filter((p) => p.playlistId === this.id);
			this.#set(body.data);
			this.#items(waiting.reduce((it, p) => applyOp(it, p.op), body.data.items));
			this.status = 'ready';
		} catch {
			this.status = this.pl ? 'ready' : 'failed';
		}
	}

	/** Apply at once, then send. Offline (`online` false) it waits on the phone. */
	async run(op: PlaylistItemOp, online: boolean): Promise<OpResult> {
		const before = this.pl;
		if (before) this.#items(applyOp(before.items, op));
		const opId = uuid();
		const who = owner();
		if (!online && who) {
			writePending(storage(), [...readPending(storage(), who), { opId, owner: who, playlistId: this.id, op }]);
			return { ok: 'queued' };
		}
		const r = await this.#send(op, opId);
		if (!r.ok) {
			if (before) this.#set(before);
			if (r.code === 'stale') void this.load();
		}
		return r;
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
		let body: ApiOk<ItemsReply> | ApiError;
		try {
			const res = await this.#fetch(`/api/me/playlists/${encodeURIComponent(this.id)}/items`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json', 'idempotency-key': opId },
				body: JSON.stringify(op)
			});
			body = (await res.json()) as ApiOk<ItemsReply> | ApiError;
		} catch {
			return { ok: false, code: 'offline' };
		}
		if (!body.ok) return { ok: false, code: body.code };
		// The server's order wins.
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
