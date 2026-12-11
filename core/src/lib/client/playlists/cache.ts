// G-12 (AR-04): your playlists mirrored on this phone, so offline shows "the lists saved on this phone" and a reload
// rebuilds them. The copy names whose lists they are, so on a shared or handed-over phone the next person never sees
// the last one's, and a copy that isn't theirs is removed. Pure, so it is unit-tested apart from the store.
import type { MeView, PlaylistSummary } from '$lib/contract';
import { forgetQueue } from '$lib/party/ops';
import { forgetSessionPages } from '$lib/sw-policy';

/** Versioned, so a later shape never reads an old one. */
export const CACHE_KEY = 'enc.playlists.v1';

/** Whose lists these are: the person when known, else this phone's singer. */
export const ownerOf = (me: Pick<MeView, 'singerId' | 'personId'> | null | undefined): string | null =>
	me ? (me.personId ?? me.singerId) : null;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined;

/** Who this phone last was, so a cold load offline, before the first snapshot names `me`, still reads its own lists.
 *  An `enc.playlist…` key with an `owner` like the rest, so forgetPlaylists clears it for anyone else. */
export const OWNER_KEY = 'enc.playlist.owner.v1';
const RETIRED_PENDING_KEY = 'enc.playlist.pending.v1';

/** Offline, so no snapshot can name `me` yet: the browser says so, or the socket is down (#2645 review). */
export const offlineNow = (connection: string): boolean =>
	connection === 'offline' ||
	connection === 'reconnecting' ||
	(typeof navigator !== 'undefined' && navigator.onLine === false);

/** `me`'s owner when the phone knows it; while `offline`, the one it last knew; else null. Online, a snapshot is on the
 *  way and says who this phone is, so the last one is never guessed at (#2645 review). */
export function phoneOwner(me: Parameters<typeof ownerOf>[0], storage: Store, offline: boolean): string | null {
	const known = ownerOf(me);
	if (known || !offline) return known;
	try {
		const v = JSON.parse(storage?.getItem(OWNER_KEY) ?? 'null') as { owner?: unknown } | null;
		return typeof v?.owner === 'string' ? v.owner : null;
	} catch {
		return null;
	}
}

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

/** G-17 §7 (AR-22): a list deleted on this phone leaves its owner's copy at once. */
export function dropFromCache(storage: Store, owner: string | null, id: string): void {
	const kept = readCache(storage, owner);
	if (kept)
		writeCache(
			storage,
			owner,
			kept.filter((p) => p.id !== id)
		);
}

/** G-13's own store of waiting edits, retired for the own-edit queue (#5292): its rows, read once as the queue's
 *  playlist writes (each keeps its `opId`, so a resend the server already took is answered from its replay), and the
 *  key removed. A broken row is left out. */
export function carryPending(
	storage: Store
): { opId: string; owner: string; method: 'PUT'; path: string; body: unknown }[] {
	try {
		const raw = storage?.getItem(RETIRED_PENDING_KEY);
		if (!raw) return [];
		storage?.removeItem(RETIRED_PENDING_KEY);
		const rows: unknown = JSON.parse(raw);
		if (!Array.isArray(rows)) return [];
		const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
		return rows
			.filter((r) => str(r?.opId) && str(r?.owner) && str(r?.playlistId) && r?.op && typeof r.op === 'object')
			.map((r) => ({
				opId: r.opId,
				owner: r.owner,
				method: 'PUT' as const,
				path: `/api/me/playlists/${encodeURIComponent(r.playlistId)}/items`,
				body: r.op
			}));
	} catch {
		return [];
	}
}

/** Every playlist copy on this phone (`enc.playlist…`: these lists, and G-13's lists) that isn't `owner`'s goes, at
 *  the next snapshot after I'm someone else, Sign out phones or Delete me, and at once on Leave or a new join (`owner`
 *  null: all of them), but not on a removal (S-08, DL-OWN-21). Any future `enc.playlist*` key must carry an `owner`,
 *  or this removes it as no one's.
 *  Then it remembers `owner` as who this phone is (OWNER_KEY). */
export function forgetPlaylists(storage: Storage | undefined, owner: string | null): void {
	if (!storage) return;
	try {
		if (owner) storage.setItem(OWNER_KEY, JSON.stringify({ owner }));
		const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(
			(k): k is string => !!k?.startsWith('enc.playlist')
		);
		for (const k of keys) {
			let v: unknown = null;
			try {
				v = JSON.parse(storage.getItem(k) ?? 'null');
			} catch {
				// broken: removed as no one's
			}
			if (Array.isArray(v)) {
				const mine = v.filter((x: { owner?: unknown }) => owner && x?.owner === owner);
				if (!mine.length) storage.removeItem(k);
				else if (mine.length !== v.length) storage.setItem(k, JSON.stringify(mine));
			} else if (!owner || (v as { owner?: unknown } | null)?.owner !== owner) storage.removeItem(k);
		}
	} catch {
		// private mode: nothing was kept
	}
}

/** Removed, and no one named since (S-08, DL-OWN-21, #5416): kept past a reload, so a snapshot that names no one leaves
 *  your lists and waiting edits as they are. Not an `enc.playlist…` key, so forgetPlaylists never takes it. */
const REMOVED_KEY = 'enc.removed-kept.v1';

export function keptAfterRemoval(storage: Store): boolean {
	try {
		return storage?.getItem(REMOVED_KEY) === '1';
	} catch {
		return false;
	}
}

export function keepAfterRemoval(storage: Store, on: boolean): void {
	try {
		if (on) storage?.setItem(REMOVED_KEY, '1');
		else storage?.removeItem(REMOVED_KEY);
	} catch {
		// private mode: nothing was kept
	}
}

/** This phone's person changed without a snapshot (Leave the room, a new join, #2645 review): the last guest's copies
 *  and the remembered owner go, so nothing reads them before the new guest's first snapshot writes them in. So do
 *  their waiting ops (#4601) and the pages the service worker kept for them (#4596). */
export function forgetThisPhone(): void {
	const storage = typeof localStorage === 'undefined' ? undefined : localStorage;
	keepAfterRemoval(storage, false);
	forgetPlaylists(storage, null);
	forgetQueue(storage);
	void forgetSessionPages();
}
