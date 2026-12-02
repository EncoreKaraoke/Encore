import type { PageServerLoad } from './$types';
import { isHost } from '$lib/server/host-gate';

// Kept phones (Reset phones, Reset password) live on /admin's Accounts now; this page only unlocks.
export const load: PageServerLoad = ({ cookies }) => ({ host: isHost(cookies) });
