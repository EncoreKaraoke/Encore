// Ready for tonight's requests (H-04 §6, 03 D-13, D-39): which request each check's fix sends, and Start the party.
// Nothing is queued offline.
import { api, type ApiResult } from '$lib/party/api';
import type { Check } from '$lib/contract';

type Send = <T>(path: string, body?: unknown) => Promise<ApiResult<T>>;
const at = (id: string) => `/api/room/checks/${encodeURIComponent(id)}`;

/** A fix button's action as its request: `tv.pair` and `test.play` are the recheck, the sound test plays the chime. */
export function fixRequest(id: Check['id'], action: string): { path: string; body?: unknown } | null {
	if (action === 'sound.test') return { path: `${at('sound')}/test` };
	if (action === 'sound.heard') return { path: `${at('sound')}/heard`, body: { heard: true } };
	if (action === 'tv.pair' || action === 'test.play') return { path: `${at(id)}/recheck` };
	return null;
}

/** D-39: a second press (`409 stale`, someone started it first) counts as started; `410 room_ended` is S-07's `/ended`
 *  (AR-31). */
export async function startParty(post: Send = api.post): Promise<'started' | 'ended' | 'failed'> {
	const res = await post('/api/room/start', {});
	if (res.ok || res.code === 'stale') return 'started';
	return res.code === 'room_ended' ? 'ended' : 'failed';
}
