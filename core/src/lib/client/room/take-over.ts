// #6162 (AT-SET-12): Room settings' host row asks to take host, counts 2:00 down from the server's clock, then offers
// Take host now. Only a kept person's own phone gets the count (`takeAt`); anyone else's ask just waits. See
// docs/FRONTEND.md#c-01-room-settings and docs/SERVER.md#the-room-host.
import { api, type ApiResult } from '$lib/party/api';
import type { HostState } from '$lib/contract/roles';

type Post = <T>(path: string, body?: unknown) => Promise<ApiResult<T>>;

/** The ask is with the host; `takeAt` (server epoch ms) is when this phone may take host, null for no count. A second
 *  ask inside 2 min is a cooldown that names the same `takeAt`, so a reload counts from where it was. */
export type Asked = { takeAt: number | null };

const at = (iso: string | undefined): number | null => {
	const ms = Date.parse(iso ?? '');
	return Number.isFinite(ms) ? ms : null;
};

/** One ask at a time: a double tap sends one POST. */
let asking = false;
export async function askToTake(post: Post = api.post): Promise<Asked | 'failed' | 'busy'> {
	if (asking) return 'busy';
	asking = true;
	const res = await post<{ takeAt?: string }>('/api/room/host/ask', { control: 'host' }).finally(
		() => (asking = false)
	);
	if (res.ok) return { takeAt: at(res.data.takeAt) };
	if (res.code === 'cooldown') return { takeAt: at('detail' in res ? res.detail?.takeAt : undefined) };
	return 'failed';
}

/** Cancel: the ask no longer leads to a takeover. The row goes back either way; a lost DELETE only leaves a count the
 *  phone no longer shows. */
export async function cancelAsk(del: Post = api.delete): Promise<void> {
	await del('/api/room/host/ask', {});
}

export type TakeOverOutcome =
	| { kind: 'took'; host: HostState }
	/** Not yet: the server's `takeAt` is later than the phone thought. */
	| { kind: 'wait'; takeAt: number }
	/** The ask no longer counts (the host changed, handed over, or it was cancelled), or this phone isn't proven. */
	| { kind: 'refused' };

export async function takeOver(post: Post = api.post): Promise<TakeOverOutcome> {
	const res = await post<{ host: HostState }>('/api/room/host', { takeover: true });
	if (res.ok) return { kind: 'took', host: res.data.host };
	const wait = res.code === 'cooldown' ? at('detail' in res ? res.detail?.takeAt : undefined) : null;
	return wait === null ? { kind: 'refused' } : { kind: 'wait', takeAt: wait };
}
