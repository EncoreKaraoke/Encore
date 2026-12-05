// C-14 Add songs to a crate (§5, §7, §11): what the sheet lists and how it talks to the server. The lists are pure;
// the server calls are the defaults the sheet's caller may replace (the gallery does).
import type { ApiError, ApiOk, CrateItemsOp, SearchLibraryResult, Shelf, Song } from '$lib/contract';
import { MAX_ADD_MANY } from '$lib/contract/crates';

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

/** The matches: the library's ready ones first, then the ones it can't make tonight, without the crate's (§5). */
export function matchesOf(r: SearchLibraryResult, inCrate: ReadonlySet<string>): Song[] {
	return capped([...r.ready, ...r.cant], inCrate);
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

/** Ticks are kept by song id in the order they were made, which is the order they are added (§6). */
export function toggled(ticked: readonly string[], id: string): string[] {
	return ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id];
}

export type AddAnswer = { ok: true; undo: string } | { ok: false; code: 'locked' | 'not_found' | 'failed' };

export interface AddSongsApi {
	/** The history shelves (D-10); null when they can't be read. */
	shelves: () => Promise<Shelf[] | null>;
	/** The library part of the one search (D-36); null when it fails. */
	search: (q: string, signal: AbortSignal) => Promise<SearchLibraryResult | null>;
	/** One `add-many` (D-42), answering with its Undo. */
	add: (crateId: string, songIds: string[]) => Promise<AddAnswer>;
	/** Spends that Undo: removes exactly the items the call made. */
	undo: (crateId: string, token: string) => Promise<boolean>;
}

async function read<T>(res: Response): Promise<T | null> {
	const body = (await res.json()) as ApiOk<T> | ApiError;
	return body.ok ? body.data : null;
}

async function items(crateId: string, op: CrateItemsOp): Promise<ApiOk<{ undo?: string }> | ApiError> {
	const res = await fetch(`/api/room/crates/${encodeURIComponent(crateId)}/items`, {
		method: 'PUT',
		headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
		body: JSON.stringify(op)
	});
	return (await res.json()) as ApiOk<{ undo?: string }> | ApiError;
}

export const serverApi: AddSongsApi = {
	shelves: async () => {
		try {
			return await read<Shelf[]>(await fetch('/api/room/shelves'));
		} catch {
			return null;
		}
	},
	search: async (q, signal) => {
		try {
			return await read<SearchLibraryResult>(
				await fetch(`/api/songs/search?q=${encodeURIComponent(q)}&part=library`, { signal })
			);
		} catch {
			return null;
		}
	},
	add: async (crateId, songIds) => {
		try {
			const body = await items(crateId, { op: 'add-many', songIds: songIds.slice(0, MAX_ADD_MANY) });
			if (body.ok) return body.data.undo ? { ok: true, undo: body.data.undo } : { ok: false, code: 'failed' };
			return { ok: false, code: body.code === 'locked' || body.code === 'not_found' ? body.code : 'failed' };
		} catch {
			return { ok: false, code: 'failed' };
		}
	},
	undo: async (crateId, token) => {
		try {
			return (await items(crateId, { op: 'undo', undo: token })).ok;
		} catch {
			return false;
		}
	}
};
