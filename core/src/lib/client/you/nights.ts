// G-29's "Your nights" count (D-35): `MeNights.count` from GET /api/me/nights, cached per singer so the You tab
// repaints it at once. No snapshot field carries it, so `MeView` is untouched. See docs/FRONTEND.md#settings.
import { writable, type Readable } from 'svelte/store';
import type { ApiOk } from '$lib/contract';
import type { MeNights } from '$lib/contract/nights';
import { api } from '$lib/party/api';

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

/** GET /api/me/nights, read directly: the list for G-33 and the count for G-29. Null on any failure, with no error
 *  state (G-29 §5): the cache is left as it was. */
export async function loadNights(singer: string | undefined, f: typeof fetch = fetch): Promise<MeNights | null> {
	if (!singer) return null;
	asking = singer;
	try {
		const res = await f('/api/me/nights');
		if (!res.ok) return null;
		const { data } = (await res.json()) as ApiOk<MeNights>;
		if (asking === singer) store.set({ singer, count: data.count });
		return data;
	} catch {
		return null;
	}
}

/** No one is joined (Leave, or another singer on this phone): keep nothing. */
export function forgetNights(): void {
	asking = null;
	store.set(null);
}

/** G-33's switch: `PUT /api/me/nights/keep`. Keep off answered the list empty while the kept nights stayed, so Keep
 *  back on reads it again (#4018). A refusal throws, for C13's optimistic toggle to undo. */
export async function saveKeep(
	singer: string | undefined,
	keep: boolean,
	shown: MeNights,
	f: typeof fetch = fetch
): Promise<MeNights> {
	const res = await api.put<{ keep: boolean }>('/api/me/nights/keep', { keep }, f);
	if (!res.ok) throw res;
	const now = { ...shown, keep: res.data.keep };
	return (res.data.keep && (await loadNights(singer, f))) || now;
}
