// C-01 §4's Crates row value: the room's crate count, hidden and under-3-ready ones too (`GET /api/room/crates?all=1`,
// as C-12 lists them), and the names behind it for the Feature a crate row (#4935). Kept per `cratesRev`: the hub and
// the split view share one read, and C-12's own list fills it (on a cold /room/crates the split view's read and C-12's
// both go out).
import { derived, writable, type Readable } from 'svelte/store';
import type { CrateSummary } from '$lib/contract';
import { request } from '$lib/party/api';

type Named = Pick<CrateSummary, 'id' | 'name'>;
/** A night's crate revision (`revOf`); a bare number in tests. */
type Rev = string | number | undefined;

/** The count's key: `cratesRev` starts again in another room, so the night is part of it (#5026). */
export const revOf = (room: { nightId: string; cratesRev: number } | null | undefined): Rev =>
	room ? `${room.nightId}:${room.cratesRev}` : undefined;

const store = writable<readonly Named[] | null>(null);
/** The newest revision asked about or seen, so an older answer never replaces a newer count. */
let latest: Rev;
let have: Rev;
let pending: Promise<void> | null = null;

export const crateCount: Readable<number | null> = derived(store, (l) => l?.length ?? null);
/** A crate's name by id, from the same read; undefined until it is in. */
type NameOf = (id: string | null | undefined) => string | undefined;
export const crateName: Readable<NameOf> = derived(
	store,
	(l): NameOf =>
		(id) =>
			id ? l?.find((c) => c.id === id)?.name : undefined
);

/** C-12 read the whole list at this revision: that is the count. */
export function crateCountSeen(rev: Rev, list: readonly Named[]): void {
	latest = have = rev;
	pending = null;
	store.set(list);
}

/** Reads the count unless it is known at `rev`. A failed read keeps the last count shown, and the next call tries again. */
export function loadCrateCount(rev: Rev, f: typeof fetch = fetch): Promise<void> {
	if (have === rev && have !== undefined) return Promise.resolve();
	if (pending && latest === rev) return pending;
	latest = rev;
	const read = (pending = request<CrateSummary[]>('/api/room/crates?all=1', {}, f).then((res) => {
		if (pending === read) pending = null;
		if (latest !== rev || !res.ok || !Array.isArray(res.data)) return;
		have = rev;
		store.set(res.data);
	}));
	return read;
}

/** Leave, or another room: no count. */
export function forgetCrateCount(): void {
	latest = have = undefined;
	pending = null;
	store.set(null);
}
