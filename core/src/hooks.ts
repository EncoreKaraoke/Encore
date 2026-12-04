// Universal hooks (server and browser alike).
import type { Reroute } from '@sveltejs/kit';

/** ENC-TVF-001: `/tv?ui=next` is the new TV, served by its own route (`routes/tv/next`) so the old `/tv` page's
 *  bundle stays as it is. That route's load sends anyone not previewing (DL-BLD-58) back to plain `/tv`. shortcut: until the TV
 *  switch PR, which deletes the old page and drops this. */
export const reroute: Reroute = ({ url }) => {
	if (url.pathname === '/tv' && url.searchParams.get('ui') === 'next') return '/tv/next';
};
