// D-35 GET /api/me/nights/{id} -> ApiOk<NightRecap>: one of your ended nights (G-34). A night you sang nothing in,
// or one deleted, is 404 `not_found`, whoever else sang. See docs/SERVER.md#your-night.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { asHistoryCaller } from '$lib/server/nights/http';
import { nightRecap } from '$lib/server/nights/history';
import { knownZone, ZONE_COOKIE } from '$lib/server/nights/year';
import { heldRead } from '$lib/server/fixture-fault';

export const GET: RequestHandler = (event) =>
	heldRead(event.locals) ??
	asHistoryCaller(event, 'read', (app, { owner }) => {
		const recap = nightRecap(app, owner, event.params.id ?? '', knownZone(event.cookies.get(ZONE_COOKIE)));
		return recap ? apiOk(recap) : apiFail(404, 'not_found');
	});
