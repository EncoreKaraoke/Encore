// Ready for tonight (proposal 39): a Party page, anyone joined. The rows come with the page, so it paints whole;
// opening it then runs Check again, and the page reads the answers as they land. See docs/FRONTEND.md#ready-for-tonight.
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { partyGate } from '$lib/server/settings-gate';
import { joinOrigin, typedOrigin } from '$lib/server/public-origin';
import { joinAddressLabel } from '$lib/tv/join-address';
import { forGuest } from '$lib/server/checks/build';
import { legacyReadyRows } from '$lib/ws/legacy-adapter';

export const load: PageServerLoad = async (event) => {
	const { host } = partyGate(event);
	const checks = await getApp().checks.refresh(getApp());
	return {
		// shim: legacy-adapter. The D-13 checks as the old rows; the technical details are the admin's.
		rows: legacyReadyRows(host ? checks : forGuest(checks)),
		tvAddress: `${joinAddressLabel(typedOrigin(joinOrigin(event.request, event.url)))}/tv`
	};
};
