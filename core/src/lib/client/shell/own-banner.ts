// S-01 §3: which routes draw the connection banner in their own column (OWN_BANNER), and S-09's waking. EncShell asks
// these and hands the answer to `screen-banner`, which imports no party store: the root error page reaches it on every
// route, /tv included.
import { page } from '$app/state';
import { party } from '$lib/party/store.svelte';

/** The routes that draw the banner in their own column, where the prototype's screens call `connBanner()`: G-05
 *  Discover under its heading, also under a cold `/line` or `/now` drawer; Room settings and its pages first in RoomShell's body; You, its pages and Playlists
 *  under the title row (app.js `page()`); join-name and the turn screens first in their body. */
const OWN_BANNER: ReadonlySet<string> = new Set([
	'/(client)',
	'/(client)/line',
	'/(client)/now',
	'/(client)/now/deck',
	...['', '/crates', '/host', '/people', '/people/[personId]', '/phases', '/sound', '/turns'].map(
		(p) => `/(client)/room${p}`
	),
	...['', '/behind', '/lyrics', '/screen'].map((p) => `/(client)/room/tv${p}`),
	...['', '/account', '/help', '/name', '/nights', '/nights/[id]', '/phone'].map((p) => `/(client)/you${p}`),
	'/(client)/playlists',
	'/(moment)/join/[code]',
	'/(moment)/turn'
]);

/** S-09 is up: the box is starting, as the page's load said (the (client) layout's `starting`) or the socket since. */
export const waking = (): boolean => party.starting || page.data.starting === true;

/** Whether the route draws the banner itself. The shell and the screen both ask this, so exactly one draws it. While
 *  the box is starting, S-09 takes the page's place, so the shell's slot draws it (S-09-AT-09). */
export const screenOwnsBanner = (): boolean => !waking() && OWN_BANNER.has(page.route.id ?? '');
