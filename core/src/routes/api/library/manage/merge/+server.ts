// POST /api/library/manage/merge — { keepId, dropId } -> one song from two: dropId's queued turns, plays, recaps
// and saves become keepId's, and dropId is deleted. 409 while dropId is playing. Host only. See docs/SERVER.md#same-song.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp, mergeSongsNow } from '$lib/server/app';
import { can } from '$lib/server/capabilities';
import { isHost } from '$lib/server/host-gate';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';

export const POST: RequestHandler = async ({ request, cookies }) => {
	if (!can({ host: isHost(cookies) }, 'media:delete'))
		return json({ error: 'only the host can merge songs' }, { status: 403 });
	const body = await readJsonBody(request);
	const keepId = requiredString(body, 'keepId');
	const dropId = requiredString(body, 'dropId');
	if (!keepId || !dropId) return json({ error: 'keepId and dropId required' }, { status: 400 });
	const result = await mergeSongsNow(getApp(), keepId, dropId);
	if ('refused' in result) {
		return result.refused === 'playing'
			? json({ error: "it's playing now; merge it after its turn", reason: 'playing' }, { status: 409 })
			: json({ error: 'unknown media' }, { status: 404 });
	}
	return json({ ok: true, moved: result.moved });
};
