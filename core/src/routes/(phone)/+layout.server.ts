// The old phone pages left (This machine and `/host`). Their only server load is S-02's fixture fault.
import type { LayoutServerLoad } from './$types';
import { failOnFixtureFault } from '$lib/server/fixture-fault';

export const load: LayoutServerLoad = ({ locals }) => {
	failOnFixtureFault(locals);
	return {};
};
