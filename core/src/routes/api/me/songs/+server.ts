// NEW-05 GET /api/me/songs -> ApiOk<MeSongs>: Sung before, the latest first, each with the key and guide your next add
// of it uses. See docs/SERVER.md#your-night.
import type { RequestHandler } from '@sveltejs/kit';
import { apiOk } from '$lib/server/http/api';
import { asHistoryCaller } from '$lib/server/nights/http';
import { meSongs } from '$lib/server/nights/history';

export const GET: RequestHandler = (event) =>
	asHistoryCaller(event, 'read', (app, { me, owner }) => apiOk(meSongs(app, me, owner)));
