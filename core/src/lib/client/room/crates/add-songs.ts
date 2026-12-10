// C-14 Add songs to a crate (§5, §7, §11): what the sheet lists and how it talks to the server. The lists are pure;
// the server calls are the defaults the sheet's caller may replace (the gallery does).
import type { CrateItemsOp, SearchLibraryResult, SearchOnlineResult, Shelf, Song } from '$lib/contract';
import { MAX_ADD_MANY } from '$lib/contract/crates';
import { api, request } from '$lib/party/api';

/** At most this many rows show, history or matches (§3). */
export const MAX_ROWS = 12;

/** The history list: The room loves, then Sung tonight, deduped, without the crate's songs, at most 12 (§5). */
export function historyOf(shelves: readonly Shelf[], inCrate: ReadonlySet<string>): Song[] {
	const order = ['room-loves', 'sung-tonight'] as const;
	return capped(
		order.flatMap((id) => shelves.find((s) => s.id === id)?.songs ?? []),
		inCrate
	);
}

/** The matches, as G-06 orders them: the library's ready ones, then online ones (they need prep), then the ones it
 *  can't make tonight, without the crate's (§5). */
export function matchesOf(r: SearchLibraryResult, inCrate: ReadonlySet<string>, online: readonly Song[] = []): Song[] {
	return capped([...r.ready, ...online, ...r.cant], inCrate);
}

function capped(songs: readonly Song[], inCrate: ReadonlySet<string>): Song[] {
	const seen = new Set<string>();
	const out: Song[] = [];
	for (const s of songs) {
		if (inCrate.has(s.id) || seen.has(s.id)) continue;
		seen.add(s.id);
		out.push(s);
		if (out.length === MAX_ROWS) break;
	}
	return out;
}

/** A row's state note after the artist, or none for a ready song (§3). */
export function noteOf(state: Song['state']): 'needsPrep' | 'cant' | 'held' | null {
	return state === 'prep' ? 'needsPrep' : state === 'cant' ? 'cant' : state === 'held' ? 'held' : null;
}

/** Ticks are kept by song id in the order they were made, which is the order they are added (§6). One add-many takes
 *  at most `MAX_ADD_MANY`, so a tick past that is refused, and the toast counts what was sent. */
export function toggled(ticked: readonly string[], id: string): string[] {
	if (ticked.includes(id)) return ticked.filter((x) => x !== id);
	return ticked.length < MAX_ADD_MANY ? [...ticked, id] : [...ticked];
}

export type AddAnswer = { ok: true; undo: string } | { ok: false; code: 'locked' | 'not_found' | 'failed' };

export interface AddSongsApi {
	/** The history shelves (D-10); null when they can't be read. */
	shelves: () => Promise<Shelf[] | null>;
	/** The library part of the one search (D-36); null when it fails. */
	search: (q: string, signal: AbortSignal) => Promise<SearchLibraryResult | null>;
	/** Its online part, from `ONLINE_MIN` characters: songs the box would fetch and prepare; null when it fails. */
	online: (q: string, signal: AbortSignal) => Promise<Song[] | null>;
	/** One `add-many` (D-42), answering with its Undo. */
	add: (crateId: string, songIds: string[]) => Promise<AddAnswer>;
	/** Spends that Undo: removes exactly the items the call made. Null when it did; else why not (#4939). */
	undo: (crateId: string, token: string) => Promise<null | 'undo_expired' | 'failed'>;
}

const items = (crateId: string, op: CrateItemsOp) =>
	api.put<{ undo?: string }>(`/api/room/crates/${encodeURIComponent(crateId)}/items`, op);
const part = <T>(q: string, which: 'library' | 'online', signal: AbortSignal) =>
	request<T>(`/api/songs/search?q=${encodeURIComponent(q)}&part=${which}`, { signal });

export const serverApi: AddSongsApi = {
	shelves: async () => {
		const r = await api.get<Shelf[]>('/api/room/shelves');
		return r.ok ? r.data : null;
	},
	search: async (q, signal) => {
		const r = await part<SearchLibraryResult>(q, 'library', signal);
		return r.ok ? r.data : null;
	},
	online: async (q, signal) => {
		const r = await part<SearchOnlineResult>(q, 'online', signal);
		return r.ok ? r.data.online : null;
	},
	add: async (crateId, songIds) => {
		const r = await items(crateId, { op: 'add-many', songIds });
		if (r.ok) return r.data.undo ? { ok: true, undo: r.data.undo } : { ok: false, code: 'failed' };
		return { ok: false, code: r.code === 'locked' || r.code === 'not_found' ? r.code : 'failed' };
	},
	undo: async (crateId, token) => {
		const r = await items(crateId, { op: 'undo', undo: token });
		return r.ok ? null : r.code === 'undo_expired' ? 'undo_expired' : 'failed';
	}
};
