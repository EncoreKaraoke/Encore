// G-29's "Your nights" count (D-35): `MeNights.count` from GET /api/me/nights, cached per singer so the You tab
// repaints it at once. No snapshot field carries it, so `MeView` is untouched. See docs/FRONTEND.md#settings.
import { get, writable, type Readable } from 'svelte/store';
import type { MeNights } from '$lib/contract/nights';
import { api, request } from '$lib/party/api';
import { phoneZone } from '$lib/phone-zone';

/** What G-29 shows until an answer is in, and after a `not_joined` / `internal`: never a 0 it does not know. */
export const NIGHTS_COUNT_UNKNOWN = '–';

const store = writable<{ singer: string; count: number } | null>(null);
// The singer the latest load was for, so an answer that lands after a Leave or another load is not kept.
let asking: string | null = null;

export const nightsCount: Readable<{ singer: string; count: number } | null> = { subscribe: store.subscribe };

/** The row's value for `singer`: the cached count, or "–". */
export function nightsCountLabel(cached: { singer: string; count: number } | null, singer: string | undefined): string {
	return singer && cached?.singer === singer ? String(cached.count) : NIGHTS_COUNT_UNKNOWN;
}

/** GET /api/me/nights: the list for G-33 and the count for G-29, with the phone's zone so the server writes the dates
 *  in it (`encore_tz`, #4016). Null on any failure, with no error state (G-29 §5): the cache is left as it was. */
export async function loadNights(singer: string | undefined, f: typeof fetch = fetch): Promise<MeNights | null> {
	if (!singer) return null;
	asking = singer;
	const res = await request<MeNights>(`/api/me/nights?tz=${encodeURIComponent(phoneZone())}`, {}, f);
	if (!res.ok || typeof res.data?.count !== 'number') return null;
	if (asking === singer) store.set({ singer, count: res.data.count });
	return res.data;
}

/** Delete my history landed: this singer has no nights left. */
export function nightsDeleted(singer: string): void {
	if (asking === singer || get(store)?.singer === singer) store.set({ singer, count: 0 });
}

/** No one is joined (Leave, or another singer on this phone): keep nothing. */
export function forgetNights(): void {
	asking = null;
	store.set(null);
}

/** The latest switch, so an earlier one's answers are dropped once a later one is on its way (#4037). */
let keepSeq = 0;

/** G-33's switch: `PUT /api/me/nights/keep`. Keep off answered the list empty while the kept nights stayed, so Keep
 *  back on reads it again (#4018); Keep off leaves no nights, G-29's count included. Null when a later switch has
 *  taken over, so the page keeps what that one shows. The latest one's refusal throws, for C13's toggle to undo,
 *  carrying the server's own answer as `truth` (null when that read failed): an earlier switch it dropped may have
 *  landed, so the toggle rolls back to what the server holds, not to the page's stale value. */
export async function saveKeep(
	singer: string | undefined,
	keep: boolean,
	shown: MeNights,
	f: typeof fetch = fetch
): Promise<MeNights | null> {
	const seq = ++keepSeq;
	const res = await api.put<{ keep: boolean }>('/api/me/nights/keep', { keep }, f);
	if (seq !== keepSeq) return null;
	if (!res.ok) {
		const truth = await loadNights(singer, f);
		if (seq !== keepSeq) return null;
		throw { ...res, truth };
	}
	if (!res.data.keep) {
		// A Keep on's list read still on its way must not store its count.
		asking = null;
		if (singer) store.set({ singer, count: 0 });
		return { ...shown, keep: false };
	}
	const list = await loadNights(singer, f);
	return seq === keepSeq ? (list ?? { ...shown, keep: true }) : null;
}
