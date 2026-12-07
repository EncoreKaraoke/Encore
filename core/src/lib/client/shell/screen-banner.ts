// S-01 §3: the connection banner goes under a screen's own title row. EncShell draws it above the page for the
// screens that don't yet place it, and hands it to the ones that do (OWN_BANNER), which render it themselves.
import { getContext, setContext, type Snippet } from 'svelte';
import { page } from '$app/state';
import { party } from '$lib/party/store.svelte';

const KEY = Symbol('screen-banner');

/** The routes that draw the banner in their own column, where the prototype's screens call `connBanner()`: G-05
 *  Discover under its heading, also under a cold `/line` or `/now` drawer; Room settings and its pages first in RoomShell's body; You, its pages and Playlists
 *  under the title row (app.js `page()`); join-name and the turn screens first in their body. */
const OWN_BANNER: ReadonlySet<string> = new Set([
	'/(client)',
	'/(client)/line',
	'/(client)/now',
	...['', '/crates', '/host', '/people', '/people/[personId]', '/phases', '/sound', '/turns'].map(
		(p) => `/(client)/room${p}`
	),
	...['/behind', '/lyrics', '/screen'].map((p) => `/(client)/room/tv${p}`),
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

export const setScreenBanner = (banner: Snippet): void => void setContext(KEY, banner);

/** The shell's banner, only on a route that owns it: Discover also sits under sheets (`/song/…`) whose route doesn't. */
export const screenBanner = (): (() => Snippet | undefined) => {
	const banner = getContext<Snippet | undefined>(KEY);
	return () => (screenOwnsBanner() ? banner : undefined);
};
