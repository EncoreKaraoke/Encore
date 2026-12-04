// S-08: a dev fixture's `?state=removed` names who removed you, as the removal's own navigation does (page.state).
import type { PageServerLoad } from './$types';
import { fixtureRemoved } from '$lib/server/fixture-removed';

export const load: PageServerLoad = ({ locals }) => ({ fixture: fixtureRemoved(locals) });
