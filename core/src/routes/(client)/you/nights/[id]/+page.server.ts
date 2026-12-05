// G-34: only whether a fixture room's `?state=loading` holds this page (S-04), which `+page.ts` reads before it
// fetches the night in the phone.
import type { PageServerLoad } from './$types';
import { fixtureHolds } from '$lib/server/fixture-fault';

export const load: PageServerLoad = ({ locals }) => ({ held: fixtureHolds(locals) });
