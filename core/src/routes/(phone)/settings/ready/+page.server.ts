// Ready for tonight (proposal 39): a Party page, anyone joined. The rows come with the page, so it paints whole;
// opening it then runs Check again, and the page reads the answers as they land. See docs/FRONTEND.md#ready-for-tonight.
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { partyGate } from '$lib/server/settings-gate';
import { joinOrigin, typedOrigin } from '$lib/server/public-origin';
import { joinAddressLabel } from '$lib/tv/join-address';
import { readyFacts } from '$lib/server/ready';
import { readyRows } from '$lib/ready';

export const load: PageServerLoad = async (event) => {
	const { host } = partyGate(event);
	return {
		// The machine facts are the host's; a guest reads the same rows without them.
		rows: readyRows(await readyFacts(getApp()), { machine: host }),
		tvAddress: `${joinAddressLabel(typedOrigin(joinOrigin(event.request, event.url)))}/tv`
	};
};
