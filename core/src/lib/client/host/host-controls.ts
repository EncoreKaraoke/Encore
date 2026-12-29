// C-23 Who can do what (ENC-NGSET-008): the ten room controls, the seven Anyone / Host rows over them (WHO_ROWS), what
// a row sends, and the host's writes (D-02, D-40) as outcomes the pages act on. The rows are optimistic (C-SET-01);
// hand over (C-11's Make host) and stop are not. Nothing is queued offline. See docs/FRONTEND.md#c-23-host-controls.
import { api, type ApiResult } from '$lib/party/api';
import {
	GRANTABLE_CONTROLS,
	ROOM_CONTROLS,
	type GrantableControl,
	type HostInvite,
	type HostRestore,
	type HostState,
	type RoomControl
} from '$lib/contract/roles';

/** C-23 §3: the switches as the page lists them (03's `ROOM_CONTROLS` is in another order). */
export const LOCK_ORDER = [
	'skip',
	'playback',
	'sound',
	'line',
	'settings',
	'phases',
	'crates',
	'screens',
	'people',
	'night'
] as const satisfies readonly RoomControl[];

/** The single locks with `c` turned on or off, in 03's order; Lock everything keeps them underneath (D-40). */
export function withLock(locks: readonly RoomControl[], c: RoomControl, on: boolean): RoomControl[] {
	return ROOM_CONTROLS.filter((x) => (x === c ? on : locks.includes(x)));
}

/** ENC-NGW-005: the Line's one Lock switch. Off under Lock everything opens only the line: every other control is
 *  kept as its own single lock, and Lock everything goes off. */
export function lineLock(host: Pick<HostState, 'locks' | 'all'>, on: boolean): { locks: RoomControl[]; all: boolean } {
	return rowLock(host, ['line'], on);
}

/** ENC-NGSET-008 Who can do what: its seven rows over the ten controls, in the page's order. Change settings holds
 *  four (AT-SET-21). */
export const WHO_ROWS = [
	{ id: 'skip', controls: ['skip'] },
	{ id: 'playback', controls: ['playback'] },
	{ id: 'sound', controls: ['sound'] },
	{ id: 'line', controls: ['line'] },
	{ id: 'settings', controls: ['settings', 'screens', 'crates', 'phases'] },
	{ id: 'people', controls: ['people'] },
	{ id: 'night', controls: ['night'] }
] as const satisfies readonly { id: string; controls: readonly RoomControl[] }[];

/** A row's controls set to Host (`on`) or Anyone. Anyone under Lock everything opens only that row: every other
 *  control is kept as its own single lock, and Lock everything goes off (AT-SET-22). */
export function rowLock(
	host: Pick<HostState, 'locks' | 'all'>,
	controls: readonly RoomControl[],
	on: boolean
): { locks: RoomControl[]; all: boolean } {
	if (host.all && !on) return { locks: ROOM_CONTROLS.filter((x) => !controls.includes(x)), all: false };
	return { locks: ROOM_CONTROLS.filter((x) => (controls.includes(x) ? on : host.locks.includes(x))), all: host.all };
}

type Send = <T>(path: string, body?: unknown) => Promise<ApiResult<T>>;

/** Every tap sends the whole state; the PUT is idempotent, so the last answer wins (C-23 §11). Throws on a refusal,
 *  so the row rolls back and says Couldn't save. */
export async function putLocks(locks: RoomControl[], all: boolean, put: Send = api.put): Promise<HostState> {
	const res = await put<{ host: HostState }>('/api/room/host/locks', { locks, all });
	if (!res.ok) throw res;
	return res.data.host;
}

/** #6222 C-11 "Sam can": the person's grants with `c` turned on or off, in GRANTABLE_CONTROLS order. */
export function withGrant(held: readonly GrantableControl[], c: GrantableControl, on: boolean): GrantableControl[] {
	return GRANTABLE_CONTROLS.filter((x) => (x === c ? on : held.includes(x)));
}

/** The whole set for one person, idempotent like {@link putLocks}. Throws on a refusal: the switch rolls back. */
export async function putGrants(
	singerId: string,
	controls: GrantableControl[],
	put: Send = api.put
): Promise<GrantableControl[]> {
	const res = await put<{ controls: GrantableControl[] }>(`/api/room/people/${encodeURIComponent(singerId)}/grants`, {
		controls
	});
	if (!res.ok) throw res;
	return res.data.controls;
}

/** Hand over to one person here; the server replaces an older invite (D-02). `gone`: they left meanwhile
 *  (`not_found` / `stale`, C-23 §7); null for any other refusal. */
export async function handOver(to: string, post: Send = api.post): Promise<HostInvite | 'gone' | null> {
	const res = await post<{ invite: HostInvite }>('/api/room/host/handover', { to });
	if (res.ok) return res.data.invite;
	return res.code === 'not_found' || res.code === 'stale' ? 'gone' : null;
}

export async function cancelInvite(id: string, del: Send = api.delete): Promise<boolean> {
	return (await del(`/api/room/host/handover/${encodeURIComponent(id)}`)).ok;
}

/** Stop being host. Its toast's Undo sends back what it was, inside 5 s (`410 undo_expired` after, D-40). */
export async function stopHost(host: HostState, del: Send = api.delete): Promise<HostRestore | null> {
	const res = await del('/api/room/host');
	return res.ok ? { locks: host.locks, all: host.all, since: host.since } : null;
}

export async function restoreHost(restore: HostRestore, post: Send = api.post): Promise<boolean> {
	return (await post('/api/room/host', { restore })).ok;
}
