// NEW-06 GET /api/me/stats -> ApiOk<MeStats>: songs sung, nights and cheers got, the totals of Your nights. All 0 for
// a first-time guest or with Keep off, and the You hero then shows no line. See docs/SERVER.md#your-night.
import type { RequestHandler } from '@sveltejs/kit';
import { apiOk } from '$lib/server/http/api';
import { asHistoryCaller } from '$lib/server/nights/http';
import { meStats } from '$lib/server/nights/history';

export const GET: RequestHandler = (event) =>
	asHistoryCaller(event, 'read', (app, { me, owner }) => apiOk(meStats(app, me, owner)));
