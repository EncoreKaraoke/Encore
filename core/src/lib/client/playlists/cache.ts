// G-12 (AR-04): your playlists mirrored on this phone, so offline shows "the lists saved on this phone" and a reload
// rebuilds them. Pure, so it is unit-tested apart from the store.
import type { PlaylistSummary } from '$lib/contract';

/** Versioned, so a later shape never reads an old one. */
export const CACHE_KEY = 'enc.playlists.v1';

/** The cached lists, or null when there are none or the entry isn't ours. */
export function readCache(storage: Pick<Storage, 'getItem'> | undefined): PlaylistSummary[] | null {
	try {
		const raw = storage?.getItem(CACHE_KEY);
		const v = raw ? (JSON.parse(raw) as unknown) : null;
		return Array.isArray(v) ? (v as PlaylistSummary[]) : null;
	} catch {
		return null;
	}
}

export function writeCache(storage: Pick<Storage, 'setItem'> | undefined, list: PlaylistSummary[]): void {
	try {
		storage?.setItem(CACHE_KEY, JSON.stringify(list));
	} catch {
		// private mode or a full quota: the page still shows what it just read
	}
}
