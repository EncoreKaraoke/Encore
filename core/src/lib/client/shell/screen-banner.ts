// S-01 §3: the connection banner goes under a screen's own title row. EncShell draws it above the page for the
// screens that don't yet place it, and hands it to the ones that do (OWN_BANNER), which render it themselves.
import { getContext, setContext, type Snippet } from 'svelte';
import { page } from '$app/state';
import { party } from '$lib/party/store.svelte';

const KEY = Symbol('screen-banner');

/** The routes that draw the banner themselves: G-05 Discover, under its heading (app.js `SCR.discover`), and C-01
 *  Room settings, first in its body (RoomShell). */
const OWN_BANNER: ReadonlySet<string> = new Set(['/(client)', '/(client)/room']);

/** S-09 is up: the box is starting, as the page's load said (the (client) layout's `starting`) or the socket since. */
export const waking = (): boolean => party.starting || page.data.starting === true;

/** Whether the route draws the banner itself. The shell and the screen both ask this, so exactly one draws it. While
 *  the box is starting, S-09 takes the page's place, so the shell's slot draws it (S-09-AT-09). */
export const screenOwnsBanner = (): boolean => !waking() && OWN_BANNER.has(page.route.id ?? '');

export const setScreenBanner = (banner: Snippet): void => void setContext(KEY, banner);

/** The shell's banner, only on the screen's own route: Discover also sits under sheets (`/line`, `/song/…`). */
export const screenBanner = (): (() => Snippet | undefined) => {
	const banner = getContext<Snippet | undefined>(KEY);
	return () => (screenOwnsBanner() ? banner : undefined);
};
