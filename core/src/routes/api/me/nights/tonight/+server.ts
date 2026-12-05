// D-35 GET /api/me/nights/tonight -> ApiOk<TonightRecap>: the room's recap, the same D-17 pass the `recap` delta and
// the TV read, and your own songs tonight in the order sung (G-34 Tonight). See docs/SERVER.md#your-night.
import type { RequestHandler } from '@sveltejs/kit';
import { apiOk } from '$lib/server/http/api';
import { asHistoryCaller } from '$lib/server/nights/http';
import { tonightRecap } from '$lib/server/nights/history';
import { heldRead } from '$lib/server/fixture-fault';

export const GET: RequestHandler = (event) =>
	heldRead(event.locals) ?? asHistoryCaller(event, 'read', (app, { me }) => apiOk(tonightRecap(app, me.id)));
