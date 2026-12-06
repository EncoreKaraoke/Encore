// S-01 §3: the connection banner goes under a screen's own title row. EncShell draws it above the page for the
// screens that don't yet place it, and hands it to the ones that do (OWN_BANNER), which render it themselves.
import { getContext, setContext, type Snippet } from 'svelte';

const KEY = Symbol('screen-banner');

/** The routes that draw the banner themselves: G-05 Discover, under its heading (app.js `SCR.discover`). */
export const OWN_BANNER: ReadonlySet<string> = new Set(['/(client)']);

export const setScreenBanner = (banner: Snippet): void => void setContext(KEY, banner);

/** The shell's banner, for a screen in OWN_BANNER to render in its own column. */
export const screenBanner = (): Snippet | undefined => getContext<Snippet | undefined>(KEY);
