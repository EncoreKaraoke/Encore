// POST /api/library/manage/different — { mediaIds: [a, b] } -> "They're different": the pair is never offered as
// one song again. Host only. See docs/SERVER.md#same-song.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { can } from '$lib/server/capabilities';
import { isHost } from '$lib/server/host-gate';
import { readJsonBody } from '$lib/server/http/json-body';
import { librarySong } from '$lib/server/media/library-manage';
import { markDifferent } from '$lib/server/media/same-song';

export const POST: RequestHandler = async ({ request, cookies }) => {
	if (!can({ host: isHost(cookies) }, 'media:edit'))
		return json({ error: 'only the host can change songs' }, { status: 403 });
	const ids = (await readJsonBody(request)).mediaIds;
	if (!Array.isArray(ids) || ids.length !== 2 || ids.some((id) => typeof id !== 'string') || ids[0] === ids[1])
		return json({ error: 'mediaIds must be two different ids' }, { status: 400 });
	const [a, b] = ids as [string, string];
	const app = getApp();
	if (!librarySong(app, a) || !librarySong(app, b) || !(await markDifferent(a, b)))
		return json({ error: 'unknown media' }, { status: 404 });
	return json({ ok: true });
};
