// D-35 GET /api/me/nights/tonight -> ApiOk<TonightRecap>: the room's recap, the same D-17 pass the `recap` delta and
// the TV read, and your own songs tonight in the order sung (G-34 Tonight). Tonight's room only: an old night's seat
// or another room's session is 401 (#5033). See docs/SERVER.md#your-night.
import type { RequestHandler } from '@sveltejs/kit';
import { apiOk } from '$lib/server/http/api';
import { withCaller } from '$lib/server/http/with-caller';
import { roomCallerOf } from '$lib/server/http/caller';
import { tonightRecap } from '$lib/server/nights/history';
import { heldRead } from '$lib/server/fixture-fault';

export const GET: RequestHandler = (event) =>
	heldRead(event.locals) ??
	withCaller(event, { tag: 'your nights', who: (_, e) => roomCallerOf(e.locals.caller) }, (app, { me }) =>
		apiOk(tonightRecap(app, me.id))
	);
