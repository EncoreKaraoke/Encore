// G-12 (D-08, AR-04, AR-42): your playlists, in a client module of their own, not the party store (they are not room
// state). Read from `GET /api/me/playlists` and mirrored on the phone (`cache.ts`). No push channel: the list is read
// again when the page shows or reconnects.
import type { ApiError, ApiOk, PlaylistSummary } from '$lib/contract';
import { readCache, writeCache } from './cache';

/** What the page draws: the lists (from the server, else the phone), and whether the last read failed. */
class Playlists {
	list = $state<PlaylistSummary[] | null>(null);
	failed = $state(false);
	#asking: Promise<void> | null = null;

	/** Read the lists; a failure keeps what the phone had and says so. One read at a time. */
	load(fetcher: typeof fetch = fetch): Promise<void> {
		this.#asking ??= (async () => {
			const storage = typeof localStorage === 'undefined' ? undefined : localStorage;
			this.list ??= readCache(storage);
			try {
				const res = await fetcher('/api/me/playlists');
				const body = (await res.json()) as ApiOk<PlaylistSummary[]> | ApiError;
				if (!body.ok) throw new Error(body.code);
				this.list = body.data;
				this.failed = false;
				writeCache(storage, body.data);
			} catch {
				this.failed = true;
			} finally {
				this.#asking = null;
			}
		})();
		return this.#asking;
	}
}

export const playlists = new Playlists();
