// G-12 (D-08, AR-04, AR-42): your playlists, in a client module of their own, not the party store (they are not room
// state). Read from `GET /api/me/playlists` and mirrored on the phone (`cache.ts`), for whoever this phone is now. No
// push channel: the list is read again when the page shows or reconnects.
import type { ApiError, ApiOk, PlaylistSummary } from '$lib/contract';
import { party } from '$lib/party/store.svelte';
import { dropFromCache, offlineNow, phoneOwner, readCache, writeCache } from './cache';

/** What the page draws: the lists (from the server, else the phone), and whether the last read failed. */
class Playlists {
	list = $state<PlaylistSummary[] | null>(null);
	failed = $state(false);
	#owner: string | null = null;
	#asking: Promise<void> | null = null;
	#askingFor: string | null = null;

	/** Read the lists; a failure keeps what the phone had and says so. One read at a time per owner; a new owner's
	 *  read waits for the one in flight. */
	load(fetcher: typeof fetch = fetch): Promise<void> {
		// Before the first snapshot (a cold load offline), the owner this phone last knew.
		const owner = phoneOwner(
			party.me,
			typeof localStorage === 'undefined' ? undefined : localStorage,
			offlineNow(party.connection)
		);
		if (this.#asking && this.#askingFor === owner) return this.#asking;
		const read = async () => {
			const storage = typeof localStorage === 'undefined' ? undefined : localStorage;
			if (owner !== this.#owner) {
				// Someone else on this phone now: the last person's lists go before anything is drawn. `me` arriving
				// after the page is not someone else (the read was this phone's own), so its lists are kept as theirs.
				if (this.#owner !== null) this.list = null;
				else if (this.list) writeCache(storage, owner, this.list);
				this.#owner = owner;
			}
			this.list ??= readCache(storage, owner);
			// Try again shows S-04's rows while it reads.
			this.failed = false;
			try {
				const res = await fetcher('/api/me/playlists');
				const body = (await res.json()) as ApiOk<PlaylistSummary[]> | ApiError;
				if (!body.ok) throw new Error(body.code);
				this.list = body.data;
				writeCache(storage, owner, body.data);
			} catch {
				this.failed = true;
			}
		};
		const asking: Promise<void> = (this.#asking ?? Promise.resolve()).then(read).finally(() => {
			if (this.#asking === asking) this.#asking = null;
		});
		this.#asking = asking;
		this.#askingFor = owner;
		return asking;
	}

	/** G-17 §7 (AR-22): a list deleted on this phone leaves at once, from the page's lists and the phone's copy, so
	 *  My playlists never draws it while its next read is on the way, or after that read fails. */
	drop(id: string): void {
		const storage = typeof localStorage === 'undefined' ? undefined : localStorage;
		const owner = phoneOwner(party.me, storage, offlineNow(party.connection));
		if (this.list && owner === this.#owner) this.list = this.list.filter((p) => p.id !== id);
		dropFromCache(storage, owner, id);
	}
}

export const playlists = new Playlists();
