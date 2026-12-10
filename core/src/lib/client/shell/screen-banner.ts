// S-01 §3: the connection banner goes under a screen's own title row. EncShell draws it above the page for the
// screens that don't yet place it, and hands it to the ones that do (`own-banner.ts`), which render it themselves.
// The shell hands down its own answer, so this imports no party store: MomentShell's banner reaches it from the root
// error page, which loads on every route, /tv included.
import { getContext, setContext, type Snippet } from 'svelte';

const KEY = Symbol('screen-banner');

type Handed = { banner: Snippet; owns: () => boolean };

/** `owns`: whether this route draws the banner itself (`screenOwnsBanner`). */
export const setScreenBanner = (banner: Snippet, owns: () => boolean): void => void setContext(KEY, { banner, owns });

/** The shell's banner, only on a route that owns it: Discover also sits under sheets (`/song/…`) whose route doesn't.
 *  `over`: a full page drawn over any route (S-10) covers the shell's own slot, so it always draws it (#5089). */
export const screenBanner = (over = false): (() => Snippet | undefined) => {
	const handed = getContext<Handed | undefined>(KEY);
	return () => (over || handed?.owns() ? handed?.banner : undefined);
};
