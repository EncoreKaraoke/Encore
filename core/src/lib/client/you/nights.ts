// G-29's "Your nights" count (D-35): `MeNights.count` from GET /api/me/nights, cached per singer so the You tab
// repaints it at once. No snapshot field carries it, so `MeView` is untouched. See docs/FRONTEND.md#settings.
import { get, writable, type Readable } from 'svelte/store';
import type { MeNights } from '$lib/contract/nights';
import { request } from '$lib/party/api';
import { phoneZone } from '$lib/phone-zone';

/** What G-29 shows until an answer is in, and after a `not_joined` / `internal`: never a 0 it does not know. */
export const NIGHTS_COUNT_UNKNOWN = '–';

const store = writable<{ singer: string; count: number } | null>(null);
// The singer the latest load was for, so an answer that lands after a Leave or another load is not kept.
let asking: string | null = null;
/** The last list answered, kept for G-33 offline (#4975). */
let last: { singer: string; list: MeNights } | null = null;

export const nightsCount: Readable<{ singer: string; count: number } | null> = { subscribe: store.subscribe };

/** The row's value for `singer`: the cached count, or "–". */
export function nightsCountLabel(cached: { singer: string; count: number } | null, singer: string | undefined): string {
	return singer && cached?.singer === singer ? String(cached.count) : NIGHTS_COUNT_UNKNOWN;
}

/** GET /api/me/nights: the list for G-33 and the count for G-29, with the phone's zone so the server writes the dates
 *  in it (`encore_tz`, #4016). Null on any failure, with no error state (G-29 §5): the cache is left as it was. */
export async function loadNights(
	singer: string | undefined,
	f: typeof fetch = fetch,
	signal?: AbortSignal
): Promise<MeNights | null> {
	if (!singer) return null;
	asking = singer;
	const res = await request<MeNights>(`/api/me/nights?tz=${encodeURIComponent(phoneZone())}`, { signal }, f);
	if (!res.ok || typeof res.data?.count !== 'number') return null;
	if (asking === singer) {
		store.set({ singer, count: res.data.count });
		last = { singer, list: res.data };
	}
	return res.data;
}

/** G-33's list as last answered for this singer, so offline its rows still open (G-33 §5, #4975). */
export function lastNights(singer: string | undefined): MeNights | null {
	return singer && last?.singer === singer ? last.list : null;
}

/** The night page (G-34), a round trip to which leaves G-33's Back as it was. */
export const NIGHT_ROUTE = '/(client)/you/nights/[id]';

/** Whether G-33 was reached from `/you`, so its Back is `history.back()` (AR-42): set on arrival from `/you`, kept
 *  across a round trip to a night (G-33 AT-03, #4974), else false. `was` is what it was before this arrival. */
export function cameFromYou(
	was: boolean,
	nav: { type: string; from?: { url: { pathname: string }; route: { id: string | null } } | null }
): boolean {
	if (nav.type === 'enter') return false;
	if (nav.from?.route.id === NIGHT_ROUTE) return was;
	return nav.from?.url.pathname === '/you';
}

/** Delete my history landed: this singer has no nights left. */
export function nightsDeleted(singer: string): void {
	if (asking === singer || get(store)?.singer === singer) store.set({ singer, count: 0 });
	if (last?.singer === singer) last = { singer, list: { ...last.list, count: 0, nights: [] } };
}

/** The latest switch; the one before it still sending, which the next waits on; whether a switch of this burst was
 *  refused (#4037, the #4038 review). */
let keepSeq = 0;
let keepSlot: Promise<void> = Promise.resolve();
let burstRefused = false;
/** A Keep `PUT` that has not answered by then counts as refused (`network`), and its list read as failed, so one hang
 *  can't hold later taps (#4095). */
const KEEP_PUT_TIMEOUT_MS = 10_000;

/** No one is joined (Leave, or another singer on this phone): keep nothing, a refusal included (#4054). */
export function forgetNights(): void {
	asking = null;
	burstRefused = false;
	store.set(null);
	last = null;
}

/** What G-33's list follows: the newest tap while any save is on the way, else what the server answered (#4399).
 *  `start` takes a tap and returns its ticket; only the newest ticket's `end` lets the answer show again. */
export function keepIntent() {
	let n = 0;
	let wanted: boolean | null = null;
	return {
		start(keep: boolean): number {
			wanted = keep;
			return ++n;
		},
		end(mine: number): void {
			if (mine === n) wanted = null;
		},
		shown: (answered: boolean): boolean => wanted ?? answered
	};
}

/** G-33's switch: `PUT /api/me/nights/keep`, one at a time: each tap's PUT waits for the one before to settle, so the
 *  server ends on the last tap's value unless that one is refused. Keep off answered the list empty while the kept
 *  nights stayed, so Keep back on reads it again (#4018); Keep off leaves no nights, G-29's count included. Null when a
 *  later tap is waiting, which decides. When the last tap settles after any refusal in its burst, the list is read
 *  once more, and that is what the page shows; a refused last tap throws it as `truth` (null when the read failed),
 *  for C13's toggle to roll back to what the server holds. */
export async function saveKeep(
	singer: string | undefined,
	keep: boolean,
	shown: MeNights,
	f: typeof fetch = fetch,
	timeoutMs = KEEP_PUT_TIMEOUT_MS
): Promise<MeNights | null> {
	const seq = ++keepSeq;
	const before = keepSlot;
	let settled = () => {};
	keepSlot = new Promise((done) => (settled = done));
	await before;
	try {
		const sent = await request<{ keep: boolean }>(
			'/api/me/nights/keep',
			{ method: 'PUT', body: JSON.stringify({ keep }), signal: AbortSignal.timeout(timeoutMs) },
			f
		);
		// A 200 without a boolean `keep` says nothing about what the server holds: a refusal (#4095).
		const res: typeof sent =
			sent.ok && typeof sent.data?.keep !== 'boolean' ? { ok: false, code: 'internal', retryable: true } : sent;
		if (!res.ok) burstRefused = true;
		if (seq !== keepSeq) return null;
		if (burstRefused) {
			burstRefused = false;
			const truth = await loadNights(singer, f, AbortSignal.timeout(timeoutMs));
			if (seq !== keepSeq) return null;
			if (!res.ok) throw { ...res, truth };
			return truth ?? { ...shown, keep: res.data.keep };
		}
		if (!res.ok) throw res;
		if (!res.data.keep) {
			// A list read already on its way (a page load, Try again) must not store its count after this.
			asking = null;
			if (singer) store.set({ singer, count: 0 });
			if (singer && last?.singer === singer) last = { singer, list: { ...shown, keep: false, count: 0 } };
			return { ...shown, keep: false };
		}
		const list = await loadNights(singer, f, AbortSignal.timeout(timeoutMs));
		return seq === keepSeq ? (list ?? { ...shown, keep: true }) : null;
	} finally {
		settled();
	}
}
