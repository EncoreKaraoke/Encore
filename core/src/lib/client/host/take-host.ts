// C-22 Take host: which of its three views shows, and its three writes (D-02, D-40) as outcomes the sheet acts on.
// Not optimistic: the server decides who wins (D-02 "first wins"). See docs/FRONTEND.md#c-22-take-host.
import { api, type ApiResult } from '$lib/party/api';
import type { HostState } from '$lib/contract/roles';
import { LOCK_ORDER } from './host-controls';

export type TakeHostView = 'none' | 'other' | 'you';

/** #5279: no host, and nobody here but me, so Take host needs no confirm. */
export const aloneHere = (
	hosted: boolean,
	here: readonly { singerId: string }[],
	meId: string | null | undefined
): boolean => !hosted && !!meId && here.every((p) => p.singerId === meId);

/** No host, someone else, or you. A host away past grace is still the host (D-02), so still `other`. */
export function takeHostView(host: HostState | null, meId: string | null): TakeHostView {
	if (!host) return 'none';
	return meId && host.by.singerId === meId ? 'you' : 'other';
}

/** The locks as C-22 counts them: Lock everything is every switch C-23 shows, else the single locks among them. */
export const lockCount = (host: HostState): number =>
	host.all ? LOCK_ORDER.length : LOCK_ORDER.filter((c) => host.locks.includes(c)).length;

/** HH:MM, the phone's local time (C-22 §8 `youBody`); '' for no time: missing, unreadable, or the epoch a room with
 *  no phase picked sends (`iso(0)`), never "NaN:NaN" or 1970's clock (#3024). */
export function sinceTime(iso: string | undefined): string {
	const d = new Date(iso ?? '');
	if (!(d.getTime() > 0)) return '';
	return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export type TakeOutcome =
	| { kind: 'took'; host: HostState }
	/** Someone took it first (409): the sheet re-renders as their view, no toast. */
	| { kind: 'taken'; hostId: string }
	| { kind: 'failed' };

type Post = <T>(path: string, body?: unknown) => Promise<ApiResult<T>>;

export async function takeHost(post: Post = api.post): Promise<TakeOutcome> {
	const res = await post<{ host: HostState }>('/api/room/host', {});
	if (res.ok) return { kind: 'took', host: res.data.host };
	const hostId = res.code === 'host_taken' && 'detail' in res ? res.detail?.host : undefined;
	if (hostId) return { kind: 'taken', hostId };
	return { kind: 'failed' };
}

/** Ask the host to hand over (D-40 `control: 'host'`). A second ask inside 2 min is `429 cooldown`, which the sheet
 *  shows as the same toast without resending. One ask at a time: a tap while one is out is `busy`, which sends and
 *  shows nothing (#5127, #5311). */
let asking = false;
export async function askHost(post: Post = api.post): Promise<'asked' | 'failed' | 'busy'> {
	if (asking) return 'busy';
	asking = true;
	const res = await post('/api/room/host/ask', { control: 'host' }).finally(() => (asking = false));
	return res.ok || res.code === 'cooldown' ? 'asked' : 'failed';
}

/** The toast's Undo: stop being host again. */
export async function undoTakeHost(del: Post = api.delete): Promise<boolean> {
	return (await del('/api/room/host', {})).ok;
}
