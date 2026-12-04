// G-12 (AR-04): your playlists mirrored on this phone, so offline shows "the lists saved on this phone" and a reload
// rebuilds them. The copy names whose lists they are, so on a shared or handed-over phone the next person never sees
// the last one's, and a copy that isn't theirs is removed. Pure, so it is unit-tested apart from the store.
import type { MeView, PlaylistSummary } from '$lib/contract';

/** Versioned, so a later shape never reads an old one. */
export const CACHE_KEY = 'enc.playlists.v1';

/** Whose lists these are: the person when known, else this phone's singer. */
export const ownerOf = (me: Pick<MeView, 'singerId' | 'personId'> | null | undefined): string | null =>
	me ? (me.personId ?? me.singerId) : null;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined;

/** The cached lists when they are `owner`'s, else null; a copy that is someone else's, or broken, is removed. */
export function readCache(storage: Store, owner: string | null): PlaylistSummary[] | null {
	if (!owner) return null;
	try {
		const raw = storage?.getItem(CACHE_KEY);
		if (!raw) return null;
		const v = JSON.parse(raw) as { owner?: unknown; lists?: unknown } | null;
		if (v?.owner === owner && Array.isArray(v.lists)) return v.lists as PlaylistSummary[];
	} catch {
		// broken: removed below
	}
	try {
		storage?.removeItem(CACHE_KEY);
	} catch {
		// private mode: nothing was kept anyway
	}
	return null;
}

export function writeCache(storage: Store, owner: string | null, lists: PlaylistSummary[]): void {
	if (!owner) return;
	try {
		storage?.setItem(CACHE_KEY, JSON.stringify({ owner, lists }));
	} catch {
		// private mode or a full quota: the page still shows what it just read
	}
}
