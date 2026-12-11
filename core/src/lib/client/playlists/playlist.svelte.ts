// G-13 (D-08, AR-22, AR-23c): one playlist, read from `GET /api/me/playlists/{id}` and kept on the phone for its
// owner. Move and remove show at once, then go as `PUT …/items` with an `Idempotency-Key`; the reply's order wins,
// and a failure rolls back. Offline they go on the phone's own-edit queue (`OpQueue.write`), which sends them after
// the next snapshot wherever the guest is (#5292); until then the page shows them over the server's list.
import type { Playlist, PlaylistItem, PlaylistItemOp } from '$lib/contract';
import { api, request } from '$lib/party/api';
import type { OpQueue } from '$lib/party/ops';
import { party } from '$lib/party/store.svelte';
import { offlineNow, phoneOwner } from './cache';
import { applyOp, readList, writeList } from './playlist';
import { uuid } from '$lib/uuid';

/** The part of the own-edit queue a list uses. */
export type EditQueue = Pick<OpQueue, 'write' | 'waiting'>;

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
	#queue: () => EditQueue | null;
	#owner: string | null = null;
	/** The server's items as last read or answered, and the edits sent and not yet answered (#4028). */
	#server: PlaylistItem[] | null = null;
	#sending = new Map<string, PlaylistItemOp>(); // eslint-disable-line svelte/prefer-svelte-reactivity -- bookkeeping, never rendered

	constructor(id: string, fetcher: typeof fetch = fetch, queue: () => EditQueue | null = () => null) {
		this.id = id;
		this.#fetch = fetcher;
		this.#queue = queue;
	}

	get #path(): string {
		return `/api/me/playlists/${encodeURIComponent(this.id)}/items`;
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
		// A rename still waiting too: the name the guest gave it, not the old one (#5315 review).
		const renamed = (this.#queue()?.waiting(`/api/me/playlists/${encodeURIComponent(this.id)}`) ?? []) as {
			name?: string;
		}[];
		const name = renamed.findLast((r) => typeof r.name === 'string')?.name;
		this.#set(name === undefined ? body.data : { ...body.data, name });
		this.#items(this.#over(body.data.items));
		this.status = 'ready';
	}

	/** `items` with this list's edits still waiting on the phone, then those on their way, applied in order. */
	#over(items: PlaylistItem[]): PlaylistItem[] {
		const waiting = (this.#queue()?.waiting(this.#path) ?? []) as PlaylistItemOp[];
		return [...waiting, ...this.#sending.values()].reduce(applyOp, items);
	}

	/** Apply at once, then send. Offline (`online` false) it goes on the own-edit queue. */
	async run(op: PlaylistItemOp, online: boolean): Promise<OpResult> {
		const before = this.pl;
		if (before) {
			this.#server ??= before.items;
			this.#items(applyOp(before.items, op));
		}
		if (!online) {
			if (await this.#queue()?.write('PUT', this.#path, op)) return { ok: 'queued' };
			// No owner known at all (this phone was never anyone): nothing to keep it for, so it comes back out.
			if (this.#server) this.#items(this.#over(this.#server));
			return { ok: false, code: 'offline' };
		}
		const opId = uuid();
		this.#sending.set(opId, op);
		const r = await this.#send(op, opId);
		this.#sending.delete(opId);
		if (!r.ok) {
			// Only this edit comes back out: the server's last answer, with the other edits still on their way on top,
			// so a later edit the server already took stays.
			if (this.#server) this.#items(this.#over(this.#server));
			// A list deleted on another phone (`not_found`) reads again into the gone state, as `stale` does (§7).
			if (r.code === 'stale' || r.code === 'not_found') void this.load();
		}
		return r;
	}

	/** The toast's Undo of a move or remove (#5026): never queued offline, as #5019's rule (the toast holds it until the
	 *  socket is back), then sent once. `tooLate` when its token ran out; a `stale` list reloads and says nothing. */
	async undo(token: string): Promise<'done' | 'tooLate' | 'failed'> {
		const r = await this.run({ op: 'undo', undo: token }, true);
		if (r.ok || r.code === 'stale') return 'done';
		// The list is not what the token knew (its item gone or back already): read it again (§11).
		if (r.code !== 'not_found') void this.load();
		return r.code === 'undo_expired' ? 'tooLate' : 'failed';
	}

	async #send(op: PlaylistItemOp, opId: string): Promise<OpResult> {
		const body = await request<ItemsReply>(
			`/api/me/playlists/${encodeURIComponent(this.id)}/items`,
			{ method: 'PUT', headers: { 'idempotency-key': opId }, body: JSON.stringify(op) },
			this.#fetch
		);
		// The box never took it (no network, or core still starting): it comes back out, as any failed write (§5).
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
