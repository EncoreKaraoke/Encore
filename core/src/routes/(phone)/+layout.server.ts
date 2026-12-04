// The old phone tabs (`/`, `/queue`, `/settings`…). Their only server load is S-02's fixture fault, so
// `/?at=theo&state=error` renders the error page until `/` moves to (client).
import type { LayoutServerLoad } from './$types';
import { failOnFixtureFault } from '$lib/server/fixture-fault';

export const load: LayoutServerLoad = ({ locals }) => {
	failOnFixtureFault(locals);
	return {};
};
