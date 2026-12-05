// D-35 GET /api/me/nights -> ApiOk<MeNights>: your ended nights, newest first, and whether new ones are kept (G-33,
// G-29's count). `?tz=<IANA>` is remembered as `encore_tz`, the zone `date` is written in. See docs/SERVER.md#your-night.
import type { RequestHandler } from '@sveltejs/kit';
import { apiOk } from '$lib/server/http/api';
import { asHistoryCaller } from '$lib/server/nights/http';
import { meNights } from '$lib/server/nights/history';
import { knownZone, ZONE_COOKIE } from '$lib/server/nights/year';
import { publicOriginIsHttps } from '$lib/server/public-origin';
import { heldRead } from '$lib/server/fixture-fault';

export const GET: RequestHandler = (event) =>
	heldRead(event.locals) ??
	asHistoryCaller(event, 'read', (app, { me, owner }) => {
		const { cookies, request, url } = event;
		const asked = knownZone(url.searchParams.get('tz'));
		// Remembered so the next load, and the old You tab's year, are in this zone with no second answer to swap in.
		if (asked)
			cookies.set(ZONE_COOKIE, asked, {
				path: '/',
				httpOnly: true,
				sameSite: 'lax',
				secure: publicOriginIsHttps(request, url),
				maxAge: 60 * 60 * 24 * 365
			});
		return apiOk(meNights(app, me, owner, asked ?? knownZone(cookies.get(ZONE_COOKIE))));
	});
